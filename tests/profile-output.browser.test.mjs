import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,overlay} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';
import {openPages} from './scatter-beam.mjs';
import {stats} from './browser.mjs';
import {press} from './resident-rays.mjs';

const width=320,height=180,bytes=width*height*8;
const entry=join(ROOT,'examples/orbital/main.wl'),original=readFileSync(entry,'utf8');
const programs={plain:original,bloom:original.replace('bloom:0.0','bloom:0.12')};
const keys=['','ArrowLeft','KeyT','KeyL'];
const variants=['full','single'];
function build(source,single){
  const c=compile(entry,{readFile:overlay({[entry]:source}),emptyDepth:single,portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
  assert.deepEqual(c.meta.cinema,{curve:'reinhard'});
  assert.equal(Boolean(c.meta.emptyDepth),single);
  return c;
}

test('compile ORBITAL with and without empty depth, preserving WL animation and controls',()=>{
  assert.notEqual(programs.plain,programs.bloom);
  for(const source of Object.values(programs)){
    const traces=variants.map(v=>{
      const c=build(source,v==='single'),p=instantiate(c);
      p.init();
      return keys.map(key=>{
        if(key){p.key(key,1);p.key(key,0);p.tick();}
        p.view(0,width,height);
        const {addr,words}=p.meta.layout.uniforms;
        return {hash:p.hash(),uniforms:Array.from(p.f32.subarray(addr>>2,(addr>>2)+words))};
      });
    });
    assert.deepEqual(traces[1],traces[0]);
    assert.equal(new Set(traces[0].map(t=>t.hash)).size,keys.length);
  }
});

// Save the world in the page. Compare all pose and RGBA16F bytes, including
// the sky distance in alpha, without serializing the checkpoint over CDP.
async function checkpoint(save){
  const s=await wl.world.snapshot();
  if(save)globalThis.savedProfile=s;
  const t=s.cinema.temporal;
  const hash=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a)),
    n=>n.toString(16).padStart(2,'0')).join('');
  if(!t||t.w!==320||t.h!==180||t.slots!==0||t.poses.length!==64||
      t.image.length!==8*t.w*t.h||t.next!==(t.age&1))throw Error('invalid temporal state');
  const data=new Float16Array(t.image.buffer,t.image.byteOffset,t.image.byteLength/2);
  let peak=0;
  for(let i=0;i<data.length;i+=4){
    if(data[i+3]!==62016)throw Error('invalid sky distance '+data[i+3]);
    peak=Math.max(peak,data[i],data[i+1],data[i+2]);
  }
  if(!Number.isFinite(peak)||peak<=1)throw Error('invalid HDR range');
  return {image:await hash(t.image),poses:await hash(t.poses),age:t.age,next:t.next,
    time:t.time,jitter:t.jitter,patch:s.cinema.patch,peak};
}

async function run(p,single,frames,bloom){
  assert.equal(await p.ev('wl.renderer.gpuSampleInterval'),single?64:1);
  await p.ev('wl.world.cinema.reset();true');
  async function render(key,compact,age){
    if(key)await press(p,key);
    const rgba=await p.pixels();
    assert.equal(rgba.length,width*height*4);
    assert.ok(stats(rgba).std>5);
    const r=await p.ev(`(()=>{
      const c=wl.world.cinema.stats,m=wl.world.metrics();
      return {age:c.history+c.restoredHistory,passes:c.passes,bytes:c.targetBytes,
        drops:c.historyDrops,scale:wl.renderScale,lost:wl.lost,trap:wl.trap,
        fallback:m.adapter.fallback,ticks:m.ticks,state:wl.hash(),
        controls:['phase','yawAngle','swing','lamp','live','speed'].map(k=>wl.state('main.'+k))};
    })()`);
    assert.deepEqual([r.age,r.passes,r.bytes,r.drops],[age,compact?Number(bloom):4,bytes*(compact?Number(bloom):5),0]);
    assert.deepEqual([r.scale,r.lost,r.trap,r.fallback],[1,0,null,false]);
    return {rgba,ticks:r.ticks,state:r.state,controls:r.controls};
  }
  const snapshot=save=>p.ev('('+checkpoint+')('+save+')');
  const plain=[];
  for(const [i,key] of keys.slice(0,frames).entries())plain.push(await render(key,single,i+1));
  assert.ok(!plain[0].rgba.equals(plain[1].rgba));
  assert.ok(!plain[1].rgba.equals(plain[2].rgba));
  assert.deepEqual(await p.ev(`(async()=>{
    const c=wl.world.cinema,s=await wl.world.snapshot();
    const status=[!!s.cinema.temporal,c.stats.historyDownloads,c.stats.frames];
    c.set({taa:.5,shutter:.3});
    return [...status.slice(0,2),c.stats.frames-status[2]];
  })()`),[false,0,0]);

  // No intervening draw. The newly enabled history must contain the most
  // recent unjittered radiance, for either parity of the history index.
  const start=await snapshot(true);
  assert.equal(start.age,frames);
  assert.deepEqual(start.jitter,[0,0]);
  assert.deepEqual([start.patch.taa,start.patch.shutter],[.5,.3]);
  async function sequence(){
    const result=[];
    for(const [i,key] of ['ArrowRight','KeyR','KeyT'].entries()){
      const next=await render(key,false,frames+i+1);
      result.push({...next,history:await snapshot(false)});
    }
    assert.notEqual(result[0].history.image,start.image);
    return result;
  }
  const active=await sequence();
  await p.ev('wl.world.restore(structuredClone(savedProfile));true');
  assert.deepEqual(await snapshot(false),start);
  assert.deepEqual(await p.ev('[wl.world.cinema.stats.restoredHistory,wl.world.cinema.stats.history]'),[frames,0]);
  const replay=await sequence();
  for(const [i,f] of replay.entries())assert.ok(f.rgba.equals(active[i].rgba),'replay frame '+i);
  assert.deepEqual(replay,active);

  // Negative control. Keep the same poses, age and jitter but invalidate
  // every depth sample, which prevents reuse of the previous colour.
  await p.ev(`(()=>{
    const s=structuredClone(savedProfile);
    s.cinema.temporal.image.fill(0);
    wl.world.restore(s);
    return true;
  })()`);
  const reset=await render('ArrowRight',false,frames+1);
  assert.equal(reset.state,active[0].state);
  assert.ok(!reset.rgba.equals(active[0].rgba),'first TAA frame ignored previous radiance');
  await p.ev('wl.renderer.device.queue.onSubmittedWorkDone().then(()=>true)');
  return {plain,start,active};
}

test('output-only cinema agrees with the full graph before and after temporal expansion and restore',async t=>{
  const pages={};
  for(const [name,source] of Object.entries(programs))for(const v of variants)
    pages[name+'-'+v]=webPage(build(source,v==='single'));
  const first=[];
  await openPages(width,pages,async open=>{
    for(const name of Object.keys(programs)){
      const frames=name==='plain'?3:4;
      const read=v=>open(name+'-'+v,p=>run(p,v==='single',frames,name==='bloom'));
      const full=await read('full'),single=await read('single');
      for(const part of ['plain','active'])for(const [i,f] of full[part].entries())
        assert.ok(f.rgba.equals(single[part][i].rgba),name+' '+part+' frame '+i);
      assert.deepEqual(single,full);
      first.push(single.plain[0].rgba);
      t.diagnostic(JSON.stringify({name,frames,age:single.start.age,peak:single.start.peak}));
    }
  });
  assert.ok(!first[0].equals(first[1]),'bloom must change the displayed image');
});

test('bright backgrounds, changing bloom and live expansion retain the last resolved image',async()=>{
  const source=`
  universe {adaptive:false}
  cinema {curve:"reinhard"}
  state flash:bool=false
  on key "KeyL" down{flash=!flash}
  sky(d){
    let t=0.5+0.5*d.x
    return vec3(65000.0,61000.0+3300.0*t,45000.0*t)
  }
  on view(_a){
    camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}
    grade{exposure:0.000012,bloom:if flash {0.15} else {0.0},vignette:0.0,saturation:1.0}
  }`;
  const c=build(source,true);
  const pages={ordinary:webPage(c,undefined,{deferSky:false}),deferred:webPage(c)};
  assert.ok(pages.ordinary!==pages.deferred);
  await openPages(width,pages,async open=>{
    const run=id=>open(id,async p=>{
      const frames=[];
      for(const key of ['', 'KeyL','KeyL']){
        if(key)await press(p,key);
        frames.push(await p.pixels());
        const count=await p.ev('wl.world.cinema.stats.passes');
        assert.equal(count,id==='ordinary'||frames.length===2?1:0);
      }
      await p.ev('wl.world.cinema.set({taa:0.5,shutter:0.2});true');
      const history=await p.ev('('+checkpoint+')(false)');
      frames.push(await p.pixels());
      return {frames,history};
    });
    const a=await run('ordinary'),b=await run('deferred');
    assert.ok(!a.frames[0].equals(a.frames[1]));
    for(const [i,f] of a.frames.entries())assert.ok(f.equals(b.frames[i]),'bright frame '+i);
    assert.deepEqual(a.history,b.history);
  });
});
