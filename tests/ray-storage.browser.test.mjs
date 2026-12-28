import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';
import {png} from '../src/image.mjs';

const file=new URL('../acceptance/07/mirror-storage.wl',import.meta.url);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const full=[0,0,320,180],channels=320*180*3;
const tableBytes=16+257*16+129*4+193*16;
// The original tables overwrite all elements. This variant can hold
// their previous values even as the three input controls change.
const hold={source:readFileSync(file,'utf8')
  .replace('on key "Digit1"', 'on key "KeyH" down {controls.w=1.0-controls.w}\non key "Digit1"')
  .replace('tick -> dye {','tick -> dye {if knobs[0].w>0.5{return dye[i]}\n')
  .replace('tick -> veil {','tick -> veil {if knobs[0].w>0.5{return veil[i]}\n')
  .replace('frame -> panel {','frame -> panel {if knobs[0].w>0.5{return panel[i]}')};
const doubleBytes=tableBytes+(tableBytes-16); // knobs always has a single input allocation
const press=async (p,code)=>{await p.key(code,true);await p.key(code,false);};
const readStats=p=>p.ev(`(()=>{
  const {rayBuilds,rayTriangles,rayStorageBindings,rayStorageSwitches}=wl.world.cinema.stats;
  const {bytes,uploaded,downloaded,dispatches}=wl.world.compute.stats;
  return {rayBuilds,rayTriangles,bindings:rayStorageBindings,switches:rayStorageSwitches,
    bytes,uploaded,downloaded,dispatches};
})()`);

// Independent virtual camera behind the first mirror. Reconstruct all
// tables in double precision, interpolate at each physical hit, then
// attenuate the composite over the complete glass chord.
function spectrum(mask){
  const table=(n,compute)=>{
    const row=Array.from({length:n+1},(_,i)=>compute(i/n));
    return u=>{
      const p=Math.max(0,Math.min(n,n*u)),i=Math.min(n-1,Math.floor(p));
      return row[i].map((a,k)=>a+(p-i)*(row[i+1][k]-a));
    };
  };
  const loss=table(256,u=>{
    const v=mask&1?1-u:u;
    return [.05+.54*v,.08+.42*v*(1-v),.42*(1-v)];
  });
  const alpha=table(128,t=>[(mask&2) ? .46+.36*Math.cos(12*Math.PI*t) : .08+.25*t]);
  const panel=table(192,t=>{
    const r=.14+.74*t,g=.41+.29*Math.sin(6*Math.PI*t),b=.91-.66*t;
    return mask&4?[g,b,r]:[r,g,b];
  });
  return (x,y)=>{
    const dx=(x-159.5)/450,dy=(89.5-y)/450;
    const absorption=loss(.5+.26*5.996*dx);
    const a=alpha(.5+.34*8.996*dy)[0];
    const emitted=panel(.5+.15*9.996*(dx-.38*dy));
    const chord=2*Math.hypot(1,dx,dy);
    return emitted.map((v,k)=>Math.exp(-absorption[k]*chord)*(a*[.88,.48,.09][k]+(1-a)*v));
  };
}

async function inspect(t,p,mask,label,release=false,feedback=false){
  const image=await linearFrame(p,full,release?png(await p.shot()).rgba:undefined);
  const stats=await readStats(p);
  assert.equal(stats.rayTriangles,18);
  assert.equal(stats.bytes,feedback?doubleBytes:tableBytes);
  const hashes={hdr:digest(new Float32Array(image.hdr)),rgba:digest(image.rgba)};
  checkLinear(t,image,spectrum(mask),{label,mask,release,...stats,...hashes},channels);
  return {hashes,stats};
}

// Watch only named compute buffers. Linear and final image readbacks and
// the timestamp ring use other resources and are deliberately excluded.
function watchStorage(){
  const transfers=[];
  const Q=GPUQueue.prototype,E=GPUCommandEncoder.prototype;
  const write=Q.writeBuffer,copy=E.copyBufferToBuffer;
  const tracked=b=>/^(knobs|dye|veil|panel)( back)?$/.test(b.label);
  Q.writeBuffer=function(b,offset,data,start,n){
    if(tracked(b))transfers.push(['write',b.label,offset,n*data.BYTES_PER_ELEMENT]);
    return write.apply(this,arguments);
  };
  E.copyBufferToBuffer=function(a,offset,b){
    if(tracked(a)||tracked(b))transfers.push(['copy',a.label,b.label]);
    return copy.apply(this,arguments);
  };
  window.stopWatch=()=>{
    Q.writeBuffer=write;E.copyBufferToBuffer=copy;return transfers;
  };
  return true;
}

for(const feedback of [false,true])test('07.03 tick and frame storage feed glass, blend and emission with only control-word uploads '+(feedback?'with hold':'without feedback'),async t=>{
  const run=await harness(t);
  await run(feedback?hold:file,async p=>{
    const first=await readStats(p);
    assert.deepEqual([first.dispatches,first.bindings,first.switches,first.uploaded],[3,1,1,16]);
    await p.ev('('+watchStorage+')()');
    const active=async()=>p.ev(`['dye','veil','panel'].map(k=>wl.world.compute.buffer(k).label)`);
    let dispatches=first.dispatches,switches=1,prior=await active();
    const pairs=new Set([prior.join('/')]);
    let initial;
    for(const [key,n,mask] of [[null,0,0],['Digit1',1,1],['Digit2',2,3],['Digit3',3,7],['KeyR',5,0]]){
      if(key)await press(p,key);
      await p.ev('wl.step('+n+')');
      const {hashes,stats}=await inspect(t,p,mask,key??'boot',false,feedback);
      dispatches+=2*n+1;
      const current=await active();
      assert.deepEqual(current.map((b,i)=>Number(b!==prior[i])),feedback?[n%2,n%2,1]:[0,0,0]);
      assert.equal(stats.dispatches,dispatches);
      switches+=Number(feedback);
      assert.equal(stats.switches,switches);
      assert.equal(stats.rayBuilds,first.rayBuilds);
      assert.equal(stats.downloaded,0);
      pairs.add(current.join('/'));prior=current;
      assert.equal(stats.bindings,pairs.size);
      if(!initial)initial=hashes;
      else if(key==='KeyR')assert.deepEqual(hashes,initial);
      else assert.notEqual(hashes.hdr,initial.hdr);
    }
    assert.equal(pairs.size,feedback?4:1);
    await p.ev('wl.world.pause()');
    const paused=await inspect(t,p,0,'paused',false,feedback);
    assert.deepEqual(paused.hashes,initial);
    assert.deepEqual([paused.stats.dispatches,paused.stats.bindings,paused.stats.switches],[dispatches,pairs.size,switches]);
    const transfers=await p.ev('stopWatch()');
    t.diagnostic(JSON.stringify({transfers,pairs:[...pairs]}));
    assert.deepEqual(transfers,[['write','knobs',0,4],['write','knobs',4,4],['write','knobs',8,4],['write','knobs',0,12]]);
    assert.equal(paused.stats.uploaded,40);
    if(feedback){
      await p.ev('wl.world.resume()');
      for(const key of ['KeyH','Digit1','Digit2','Digit3'])await press(p,key);
      await p.ev('wl.step(1)');
      const frozen=await inspect(t,p,0,'held',false,true);
      assert.deepEqual(frozen.hashes,initial);
      await press(p,'KeyH');await p.ev('wl.step(1)');
      const resumed=await inspect(t,p,7,'resumed',false,true);
      assert.notEqual(resumed.hashes.hdr,initial.hdr);
    }
    assert.deepEqual(await p.ev('[wl.lost,wl.trap,wl.renderer.errors]'),[0,null,[]]);
  });
});

for(const feedback of [false,true])test('07.03 explicit snapshot, replay and new-device initialization preserve reflected GPU tables '+(feedback?'across slots':'in place'),async t=>{
  const run=await harness(t);
  await run(feedback?hold:file,async p=>{
    for(const key of ['Digit1','Digit2','Digit3'])await press(p,key);
    await p.ev('wl.step(3)');
    const original=await inspect(t,p,7,'before snapshot',false,feedback);
    assert.equal(original.stats.downloaded,0);
    const sizes=await p.ev('wl.world.snapshot().then(s=>{window.saved=s;return s.compute.data.map(a=>a.byteLength)})');
    assert.deepEqual(sizes,[16,4112,516,3088]);
    const after=async()=>{
      await press(p,'Digit1');await p.ev('wl.step(1)');
      return inspect(t,p,6,'advance',false,feedback);
    };
    const next=await after();
    assert.equal(next.stats.downloaded,tableBytes);
    await p.ev('wl.world.restore(saved);wl.world.pause()');
    const restored=await inspect(t,p,7,'restored while paused',false,feedback);
    assert.deepEqual(restored.hashes,original.hashes);
    assert.equal(restored.stats.uploaded,next.stats.uploaded+tableBytes);
    assert.equal(restored.stats.dispatches,next.stats.dispatches);
    await p.ev('wl.world.resume()');
    const replay=await after();
    assert.deepEqual(replay.hashes,next.hashes);
    assert.equal(replay.stats.downloaded,tableBytes);
    await p.ev('wl.renderer.device.destroy()');
    assert.ok(await p.until('wl.recovered===1',15000));
    // No saved GPU buffer survives device loss. Rebuild from the current
    // Wasm controls via the WL start kernels, before the next simulation tick.
    const fresh=await inspect(t,p,6,'rebuilt',false,feedback);
    assert.deepEqual(fresh.hashes,next.hashes);
    assert.deepEqual([fresh.stats.dispatches,fresh.stats.uploaded,fresh.stats.downloaded,fresh.stats.bindings],[3,16,0,1]);
    assert.deepEqual(await p.ev('[wl.lost,wl.recovered,wl.trap,wl.renderer.errors]'),[1,1,null,[]]);
  });
});

test('07.03 portable release shades all three reflected GPU tables and accepts keyboard edits',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    assert.equal(await p.ev('!wl.prog'),true);
    const initial=await inspect(t,p,0,'release boot',true);
    for(const [key,mask,bytes] of [['Digit1',1,20],['Digit2',3,24],['Digit3',7,28],['KeyR',0,40]]){
      await press(p,key);
      assert.ok(await p.until('wl.world.compute.stats.uploaded==='+bytes));
      await p.ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
      const shot=await inspect(t,p,mask,key,true);
      assert.equal(shot.stats.downloaded,0);
      assert.deepEqual([shot.stats.bindings,shot.stats.switches],[1,1]);
      if(!mask)assert.deepEqual(shot.hashes,initial.hashes);
    }
  },true);
});

// Tick jobs use the preceding value of their own storage and the latest
// completed predecessor. Frame jobs advance even when no tick was issued.
const clocks=`use s from "std/stock"
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayEnvironment:true,rayTriangles:4,curve:"linear"}
state base:[vec4;4]=[vec4(0.125);4]
storage ticks:[i32;65]
storage pairs:[vec2;65]
storage frames:[i32;65]
storage gains:[f32;65]
storage inks:[vec4;65]
storage phase:[f32;65]
compute seed(i) start -> ticks {return i}
compute advance(i) tick -> ticks {return ticks[i]+1}
compute pair(i) tick -> pairs {return vec2(f32(ticks[i]),f32(i))/128.0}
compute record(i) frame -> frames {return frames[i]+1}
compute rangeGain(i) frame -> gains {return f32(ticks[i]+frames[i])/128.0}
compute swatch(i) frame -> inks {return vec4(pairs[i],gains[i],1.0)}
compute pulse(i,step) frame -> phase {return f32(step+i)/128.0}
texture White[8,8] nearest {rect(vec2(0.0),vec2(8.0),vec4(1.0),0.0)}
material Mirror {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.0}}}
fn rgb(i:i32)->vec3 {
  let r=f32(ticks[i])/64.0+pairs[i].x
  let g=f32(frames[i])/64.0+gains[i]
  let b=inks[i].x+inks[i].z+phase[i]
  return vec3(r,g,b)
}
material Display {
  surface(f){
    let u=sample_field(base,2,f.uv).xyz+rgb(0)
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:u*sample2d(White,f.uv).xyz}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.0)) radiance vec3(0.0)
  place s.Panel with Display at transform(vec3(0.0,0.0,8.0),yaw(180deg),vec3(12.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.39479112}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}`;

test('07.03 six direct storage readers share texture, environment and grid bindings across independent clocks',async t=>{
  const run=await harness(t);
  await run({source:clocks},async p=>{
    const first=await readStats(p);
    assert.equal(first.dispatches,5);
    // ticks and frames need their old values. All four derived tables
    // feed later stages without reading their own output.
    assert.equal(first.bytes,65*(8+8+8+4+16+4));
    let ticks=0,frames=1;
    const states=new Set(['01']);
    for(const steps of [0,1,2,3,0,5,2,1]){
      await p.ev('wl.step('+steps+')');
      ticks+=steps;frames++;
      const image=await linearFrame(p,full);
      const stats=await readStats(p);
      const rgb=[3*ticks,ticks+3*frames,2*ticks+2*frames-1].map(x=>.125+x/128);
      checkLinear(t,image,()=>rgb,{ticks,frames,rgb,...stats},channels);
      states.add(String(ticks%2)+String(frames%2));
      assert.equal(stats.dispatches,1+2*ticks+4*frames);
      assert.equal(stats.bindings,states.size);
      assert.equal(stats.switches,frames);
      assert.equal(stats.rayBuilds,first.rayBuilds);
      assert.equal(stats.uploaded+stats.downloaded,0);
    }
    assert.equal(states.size,4);
    const caps=await p.ev('[wl.prog.meta.rayCells,wl.renderer.device.limits.maxStorageBuffersPerShaderStage,wl.world.metrics().bytes.fields]');
    t.diagnostic(JSON.stringify({caps}));
    assert.deepEqual(caps[0],[0,1,2,3,4,5]);
    assert.ok(caps[1]>=10);
    assert.equal(caps[2],64);
  });
});

// The second folding mirror is shaded immediately at depth two. At depth
// three the last ray misses and the renderer must replay the same hit.
// A primary-only input changes its active GPU buffer after every frame.
test('07.03 deferred illumination reuses the active storage subset through frame edits and resize',async t=>{
  const run=await harness(t);
  const scene=readFileSync(new URL('../acceptance/07/mirror-chain.wl',import.meta.url),'utf8')
    .replace('0.88,0.74,0.96','1.0,1.0,1.0')
    .replace('0.92,0.96,0.71','1.0,1.0,1.0')
    .replace('material Front {',`const palette:[vec4;2]=[vec4(0.25,0.32,0.42,1.0),vec4(0.51,0.22,0.18,1.0)]
storage primary:[f32;1]
storage pigments:[vec4;2] from palette
storage cursor:[i32;1]
compute scroll(i) tick -> cursor {return 1-cursor[i]}
compute rotate(i) frame -> primary {return 1.0-primary[i]}
fn color(f:Fragment)->vec3{
  return pigments[cursor[0]].xyz+vec3(0.25*(f.world.z-5.0),0.15*(f.uv.y-0.5),0.18*f.view.z)
}
material Front {`)
    .replace('rough:0.05,albedo:vec3(1.0)','rough:0.05,glow:vec3(max(0.0,primary[0]-1.0)),albedo:vec3(1.0)')
    .replace('vec3(1.6,1.0,1.0))','vec3(1.6,1.0,1.0)) radiance vec3(0.0)')
    .replace('vec3(0.27,0.06,0.025)','color(f)');
  const rect=[145,78,175,102],direct=[];
  for(const depth of [2,3]){
    const source=scene.replace('reflectionBounces:3','reflectionBounces:'+depth);
    await run({source},async p=>{
      assert.deepEqual(await p.ev('[wl.prog.meta.rayDeferred,wl.prog.meta.rayCells]'),[true,[1,2]]);
      await p.ev('wl.io.write({animate:false,hide:true,fold:true})');
      let index=0,switched=1,k=0;
      const primary=()=>p.ev('wl.world.compute.buffer("primary").label');
      let prior=await primary();
      for(const steps of [1,0,2,3,0]){
        await p.ev('wl.step('+steps+')');
        index^=steps%2;switched+=steps%2;
        const frame=await linearFrame(p,rect);
        const current=await primary();
        assert.notEqual(current,prior);
        prior=current;
        const stats=await readStats(p);
        assert.equal(stats.bytes,48);
        assert.deepEqual([stats.rayTriangles,stats.bindings,stats.switches,stats.uploaded,stats.downloaded],[6,2,switched,32,0]);
        const base=index?[.51,.22,.18]:[.25,.32,.42];
        checkLinear(t,frame,(x,y)=>{
          const u=(x-159.5)/480,v=(89.5-y)/480,L=10.996/(1-u);
          return [base[0]+.25*L*u,base[1]-.15*L*v/2.4,base[2]-.18*u/Math.hypot(1,u,v)];
        },{steps,depth,index,...stats},2160);
        const hash=digest(new Float32Array(frame.hdr));
        if(depth===2)direct.push(hash);
        else assert.equal(hash,direct[k]);
        if(k===1){
          await p.ev(`(()=>{const c=document.getElementById('gpu');
            c.width=256;c.height=144;wl.frame(0);c.width=320;c.height=180;wl.frame(0);})()`);
          const resized=await readStats(p);
          assert.deepEqual([resized.bindings,resized.switches],[2,switched]);
        }
        k++;
      }
    });
  }
});
