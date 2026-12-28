import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';
import {png} from '../src/image.mjs';

const file=new URL('../acceptance/07/mirror-storage-motion.wl',import.meta.url);
const scene=readFileSync(file,'utf8');
const digest=b=>createHash('sha256').update(b).digest('hex');
const rect=[104,66,216,114];
// Unfold the camera across the mirror, then invert the translated and
// sheared quad. Only omit near-silhouette samples within 1% of a UV edge.
function reference(index,bias,gain){
  const offset=.625*Math.min(index,8-index);
  const shear=[0,.375,.5,.375,0,-.375,-.5,-.375][index];
  return (x,y)=>{
    const px=(x-159.5)*6.996/180,py=(89.5-y)*6.996/180;
    const u=.5+(offset-1.25+shear*py/1.36-px)/.76,v=.5-py/1.36;
    const margin=Math.min(u,1-u,v,1-v);
    if(Math.abs(margin)<.01)return;
    return margin>0?[gain*u,gain*v,gain*(.5+.2*px+bias)]:[0,0,0];
  };
}

async function sample(t,p,index,bias,gain,label,release=false,toneFeedback=false){
  const image=await linearFrame(p,rect,release?png(await p.shot()).rgba:undefined);
  const stats=await p.ev(`(()=>{
    const {rayBuilds,rayTriangles,rayVertexPasses,rayRefits,rayVertexStorageBindings}=wl.world.cinema.stats;
    const {bytes,uploaded,downloaded,dispatches}=wl.world.compute.stats;
    return {builds:rayBuilds,faces:rayTriangles,passes:rayVertexPasses,refits:rayRefits,
      bindings:rayVertexStorageBindings,bytes,uploaded,downloaded,dispatches};
  })()`);
  const hashes={hdr:digest(new Float32Array(image.hdr)),rgba:digest(image.rgba)};
  const oracle=reference(index,bias,gain);
  let interior=0;
  checkLinear(t,image,(x,y)=>{
    const pixel=oracle(x,y);
    if(pixel&&pixel[2]>0)interior++;
    return pixel;
  },{label,index,bias,gain,...stats,...hashes},15500);
  assert.ok(interior>=580);
  assert.equal(stats.faces,4);
  // 64-byte path, two cursor slots, one pace and one gain word.
  // Tones alternate only for a recurrence.
  assert.equal(stats.bytes,64+8+4+4+(toneFeedback?8:4));
  if(!release)assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors,wl.stats().views[0].instances]'),[null,[],1]);
  return {stats,hashes};
}

const slot=p=>p.ev('wl.world.compute.buffer("cursor").label');
const key=async (p,code)=>{await p.key(code,true);await p.key(code,false);};
const advance=(p,n,bias,gain)=>p.ev('wl.io.write('+JSON.stringify({bias,gain})+');wl.step('+n+')');

for(const cap of [1,2])test('07.03 GPU-dependent displacement and independent varying and surface writes ('+cap+' segments)',async t=>{
  const run=await harness(t);
  const source=scene.replace('cinema {','cinema {reflectionBounces:'+cap+',');
  await run({source},async p=>{
    let index=0,prior,first;
    const slots=new Set();
    for(const [n,bias,gain,change] of [
      [0,0,1,'initial'],[0,0,1,'idle'],[1,0,1,'move'],[2,0,1,'move'],
      [0,.0625,1,'vary'],[0,.0625,.25,'shade'],[0,.0625,.25,'idle'],
      [3,.0625,.25,'move'],[2,0,1,'move'],[8,0,1,'cycle']
    ]){
      await advance(p,n,bias,gain);
      index=(index+n)%8;
      const active=await slot(p);
      slots.add(active);
      const {stats,hashes}=await sample(t,p,index,bias,gain,change);
      assert.equal(stats.downloaded,0);
      assert.equal(stats.bindings,slots.size);
      if(!prior){
        assert.equal(stats.dispatches,1);
        assert.equal(stats.uploaded,76);
        assert.ok(stats.refits>0);
        first=hashes;
      }else{
        const prev=prior.stats;
        // Two or eight committed ticks can leave the same physical buffer
        // active. Its content revision must still invalidate position.
        assert.equal(Number(active!==prior.active),n%2);
        assert.equal(stats.dispatches,prev.dispatches+n);
        assert.equal(stats.builds,prev.builds);
        assert.equal(stats.refits,prev.refits+Number(n>0));
        assert.equal(stats.passes,prev.passes+Number(n>0||change==='vary'));
        const edits=Number(bias!==prior.bias)+Number(gain!==prior.gain);
        assert.equal(stats.uploaded,prev.uploaded+4*edits);
        if(change==='idle'||change==='cycle')assert.deepEqual(hashes,prior.hashes);
        else assert.notEqual(hashes.hdr,prior.hashes.hdr);
      }
      prior={active,hashes,stats,bias,gain};
    }
    assert.deepEqual(prior.hashes,first);
    assert.equal(slots.size,2);
  });
});

test('07.03 vertex storage replays a saved pose and reversed motion across a buffer swap and device loss',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    await advance(p,3,.0625,.5);
    const saved=await sample(t,p,3,.0625,.5,'saved');
    const sizes=await p.ev('wl.world.snapshot().then(s=>{window.pose=s;return s.compute.data.map(a=>a?.byteLength??0)})');
    assert.deepEqual(sizes,[4,4,0,4,4]);
    async function reverse(){
      await key(p,'ArrowLeft');
      await advance(p,1,0,.875);
      return sample(t,p,2,0,.875,'reverse');
    }
    const next=await reverse();
    assert.equal(next.stats.downloaded,16);
    await p.ev('wl.world.restore(pose)');
    const restored=await sample(t,p,3,.0625,.5,'restored');
    assert.deepEqual(restored.hashes,saved.hashes);
    assert.equal(restored.stats.uploaded,next.stats.uploaded+16);
    assert.equal(restored.stats.passes,next.stats.passes+1);
    assert.equal(restored.stats.refits,next.stats.refits+1);
    const replay=await reverse();
    assert.deepEqual(replay.hashes,next.hashes);
    assert.equal(replay.stats.downloaded,16);
    await p.ev('wl.renderer.device.destroy()');
    assert.ok(await p.until('wl.recovered===1',15000));
    // The GPU-only cursor starts at zero on a fresh device. Explicit restore
    // recovers the saved GPU value as well as the CPU inputs and direction.
    const reset=await sample(t,p,0,0,.875,'fresh device');
    assert.equal(reset.stats.downloaded,0);
    await p.ev('wl.world.restore(pose)');
    const recovered=await sample(t,p,3,.0625,.5,'recovered checkpoint');
    assert.deepEqual(recovered.hashes,saved.hashes);
    assert.deepEqual((await reverse()).hashes,next.hashes);
    assert.deepEqual(await p.ev('[wl.lost,wl.recovered]'),[1,1]);
  });
});

test('07.03 a frame-only kernel updates the reflected pose once per draw and retains it while paused',async t=>{
  const run=await harness(t);
  const source=scene.replace(' tick -> cursor',' frame -> cursor');
  await run({source},async p=>{
    let prior;
    // One draw at boot. Each linearFrame invokes exactly one new frame job.
    for(let frame=2;frame<=5;frame++){
      await p.ev('wl.step(4)');
      const next=await sample(t,p,frame,0,1,'frame');
      assert.equal(next.stats.dispatches,1+frame);
      assert.equal(next.stats.bindings,2);
      if(prior){
        assert.equal(next.stats.passes,prior.stats.passes+1);
        assert.equal(next.stats.refits,prior.stats.refits+1);
      }
      prior=next;
    }
    await p.ev('wl.world.pause()');
    const hold=await sample(t,p,5,0,1,'hold');
    assert.deepEqual(hold,prior);
    await p.ev(`(()=>{const c=document.getElementById('gpu');
      c.width=256;c.height=144;wl.frame(0);c.width=320;c.height=180;wl.frame(0);})()`);
    const sized=await sample(t,p,5,0,1,'after resize');
    assert.deepEqual(sized,prior);
  });
});

test('07.03 release streams GPU vertex input with independently editable colour controls',async t=>{
  const run=await harness(t);
  await run({source:scene.replace('state speed:i32=1','state speed:i32=0')},async p=>{
    assert.equal(await p.ev('!wl.prog'),true);
    const first=await sample(t,p,0,0,1,'release',true);
    await p.ev('wl.io.write({bias:.0625,gain:.5})');
    assert.ok(await p.until('wl.world.compute.stats.uploaded===84'));
    await p.ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    const edited=await sample(t,p,0,.0625,.5,'release edit',true);
    assert.notEqual(edited.hashes.hdr,first.hashes.hdr);
    assert.equal(edited.stats.downloaded,0);
  },true);
});

// No storage is reachable from the fragment closure. Frame edits affect
// just varying(), whose helper also samples a shared state grid.
// Tick jobs write only the cursor consumed by displace().
for(const feedback of [false,true])test('07.03 mixed grid and vertex-only storage invalidate only the stages that read them '+(feedback?'with tone feedback':'without tone feedback'),async t=>{
  const run=await harness(t);
  const tone=feedback
    ? 'return if step==0 || tones[i]>=0.046875 {0.0} else {tones[i]+0.015625}'
    : 'return f32(step%4)/64.0';
  const source=scene
    .replace('storage tones:[f32;1] from bias',`state mark:[vec4;4]=[vec4(0.03125);4]
storage tones:[f32;1]
compute color(i,step) frame -> tones {${tone}}`)
    .replace('0.2*p.x+tones[0]','0.2*p.x+tones[0]+sample_field(mark,2,p.xy).x')
    .replace('f.attr.xyz*watts[0]','f.attr.xyz');
  await run({source},async p=>{
    assert.equal(await p.ev('wl.prog.meta.rayCells===undefined'),true);
    assert.deepEqual(await p.ev('wl.prog.meta.rayDeform.fields'),[0]);
    const slots=new Set();
    const observe=async()=>slots.add(await p.ev(`['cursor','tones'].map(k=>wl.world.compute.buffer(k).label).join('/')`));
    await observe();
    let index=0,frame=0,prior=await p.ev('wl.world.cinema.stats');
    for(const steps of [0,0,1,2,0,3]){
      await p.ev('wl.step('+steps+')');
      frame++;
      index=(index+steps)%8;
      const bias=.03125+(frame%4)/64;
      const next=await sample(t,p,index,bias,1,'vertex only',false,feedback);
      await observe();
      assert.equal(next.stats.bindings,slots.size);
      assert.equal(next.stats.passes,prior.rayVertexPasses+1);
      assert.equal(next.stats.refits,prior.rayRefits+Number(steps>0));
      assert.equal(next.stats.downloaded,0);
      prior=await p.ev('wl.world.cinema.stats');
    }
    assert.equal(slots.size,feedback?4:2);
  });
});
