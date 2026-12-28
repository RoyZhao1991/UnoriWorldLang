import assert from 'node:assert/strict';
import test from 'node:test';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {openPages} from './scatter-beam.mjs';
import {mem,src} from './util.mjs';

// The main view contains a planar mirror. Two coincident secondary
// cards expose stale leaf identities; changing a uniform can tilt the
// reflected ray without touching the BVH or the camera.
const source=`use s from "std/stock"
program "first hit" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayTriangles:8,curve:"linear"}
state bend:f32=0.0
state shadow:f32=0.0
state cameraX:f32=0.0
state slide:f32=0.0
state exchanged:bool=false
state shown:bool=true
uniform slope:f32=0.0
uniform fade:f32=0.0
on key "KeyN" down {bend=0.125-bend}
on key "KeyP" down {shadow=0.29-shadow}
on key "KeyX" down {cameraX=0.55-cameraX}
on key "KeyS" down {slide=1.47-slide}
on key "KeyO" down {exchanged=!exchanged}
on key "KeyH" down {shown=!shown}
material Mirror {
  surface(f){return Surface{normal:normalize(f.normal+vec3(slope,0.0,0.0)),albedo:vec3(1.0),rough:0.0,metal:1.0}}
}
material Card {
  surface(f){
    let pigment=vec3(0.19+0.15*f.local.x,0.18+fade,0.6-0.12*f.local.y)
    return Surface{normal:f.normal,glow:f.tint.xyz*pigment,albedo:vec3(0.2)}
  }
}
sky(_d){return vec3(0.0)}
on view(_a){
  slope=bend
  fade=shadow
  camera{eye:vec3(cameraX,0.0,2.0),look:vec3(0.0),fov:0.7}
  draw s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(5.0))
  if shown {
    let t=transform(vec3(slide,0.0,5.0),yaw(180deg),vec3(3.2,2.1,1.0))
    let a=vec4(1.0,1.0,0.1,1.0)
    let b=vec4(0.1,0.3,1.0,1.0)
    draw s.Panel with Card at t tint (if exchanged {b} else {a})
    draw s.Panel with Card at t tint (if exchanged {a} else {b})
  }
  sun{dir:vec3(0.0,0.0,-1.0),color:vec3(0.12),ambient:0.06}
  grade{bloom:0.0,vignette:0.0}
}`;
const page=text=>webPage(compile(mem,{...src(text),portable:true,verify:validate}));
const enabled=text=>text.replace('rayMaterials:true','rayMaterials:true,rayHitCache:true');
const key=async(p,k)=>{await p.key(k,true);await p.key(k,false);await p.ev('wl.step(1)');};

// Grab both complete outputs after a real draw. Reading unjittered
// temporal history temporarily toggles TAA, so every transition below
// seeds a fresh cache immediately before changing the tested input.
async function capture(){
  const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    x=>x.toString(16).padStart(2,'0')).join('');
  const c=wl.world.cinema,s=c.stats;
  const data=await wl.pixels(),taa=c.save().patch.taa,draws=s.frames;
  const stats={epoch:s.rayHitCacheEpoch??0,bytes:s.rayHitCacheBytes??0,reason:s.rayHitCacheReason,
    builds:s.rayBuilds};
  let snapshot;
  if(!taa)c.set({taa:.5});
  try{snapshot=c.snapshot();}finally{if(!taa)c.set({taa:0});}
  const {w,h,image}=(await snapshot).temporal;
  if(data.length!==w*h*4||image.length!==w*h*8||s.frames!==draws)throw Error('unstable readback');
  return {rgba:await hash(data),hdr:await hash(image),stats};
}
const read=p=>p.ev('('+capture+')()');
const seed=p=>p.ev('wl.pixels().then(()=>{const s=wl.world.cinema.stats;return [s.rayHitCacheEpoch??0,s.rayBuilds]})');
async function scenario(p,cache){
  const frames=[];
  async function sample(){
    const {rgba,hdr,stats}=await read(p);
    if(cache){
      assert.equal(stats.reason,null);
      assert.equal(stats.bytes,320*180*32);
      assert.ok(stats.epoch>0);
    }
    frames.push({rgba,hdr});
    return stats;
  }
  await sample();
  for(const k of ['KeyP','KeyN','KeyX','KeyS','KeyO','KeyH','KeyH']){
    const [epoch,builds]=await seed(p);
    await key(p,k);
    const s=await sample();
    if(!cache)continue;
    if(k==='KeyP'||k==='KeyN')assert.equal(s.epoch,epoch,'per-pixel invalidation only');
    else assert.ok(s.epoch>epoch,k);
    if(k==='KeyS'||k==='KeyO'||k==='KeyH')assert.ok(s.builds>builds,k);
    else assert.equal(s.builds,builds,k);
  }
  for(const channel of ['hdr','rgba']){
    assert.equal(new Set(frames.slice(0,7).map(f=>f[channel])).size,7);
    assert.equal(frames[5][channel],frames[7][channel]);
  }
  await p.ev('wl.world.snapshot().then(s=>{window.saved=s;return true})');
  await key(p,'KeyS');
  await seed(p);
  await p.ev('wl.world.restore(window.saved);true');
  await sample();
  assert.deepEqual(frames.at(-1),frames[7]);
  await p.ev('wl.world.cinema.set({gi:.45,contact:.7,taa:.63});true');
  let previous=0;
  for(let i=0;i<9;i++){
    const s=await sample();
    if(cache)assert.ok(s.epoch>previous,'jitter changes camera basis');
    previous=s.epoch;
  }
  await p.ev('wl.world.cinema.set({gi:0,contact:0,taa:0});true');
  await sample();
  assert.deepEqual(frames.at(-1),frames[7]);
  return frames;
}

test('closest-hit reuse follows material, normal, viewpoint, placement, visibility, restore and jitter',async()=>{
  const files={plain:page(source),cache:page(enabled(source))};
  await openPages(320,files,async open=>{
    const plain=await open('plain',p=>scenario(p,false));
    const cached=await open('cache',p=>scenario(p,true));
    assert.deepEqual(cached,plain);
  });
});

// Only shorten a limit in the generated test copy, not in the browser,
// WL program, shader or production runtime. Check the fallback's pixels.
function once(text,from,to){
  assert.equal(text.split(from).length,2);
  return text.replace(from,()=>to);
}
test('storage limits, failed allocation and resize preserve the ordinary transport output',async()=>{
  const cache=page(enabled(source));
  const files={plain:page(source),cache,
    slots:once(cache,'slots>dev.limits.maxStorageBuffersPerShaderStage','slots>2'),
    size:once(cache,'Math.min(dev.limits.maxStorageBufferBindingSize,dev.limits.maxBufferSize)','16*160*90'),
    failed:once(cache,'buffers.push(storage(size))','if(i===1)throw RangeError("allocation");else buffers.push(storage(size))')};
  await openPages(320,files,async open=>{
    const sequence=async(k,reason)=>open(k,async p=>{
      const frames=[];
      for(const width of [320,160,320]){
        const height=width*9/16;
        await p.ev(`(async()=>{
          const canvas=document.querySelector('canvas');
          canvas.width=${width};canvas.height=${height};
          await wl.pixels();await wl.renderer.device.queue.onSubmittedWorkDone();
        })()`);
        const {rgba,hdr,stats}=await read(p);
        if(k!=='plain'){
          const blocked=k==='size'&&width===160?null:reason;
          assert.equal(stats.reason,blocked,k);
          assert.equal(stats.bytes,blocked?0:width*height*32);
        }
        frames.push({rgba,hdr});
      }
      assert.deepEqual(frames[0],frames[2]);
      assert.notDeepEqual(frames[1],frames[2]);
      return frames;
    });
    const original=await sequence('plain');
    for(const [name,reason] of [['cache',null],['slots','binding-limit'],['size','buffer-limit'],['failed','allocation']])
      assert.deepEqual(await sequence(name,reason),original);
  });
});
test('key rollover clears prior epochs, including with a GPU-backed secondary material',async()=>{
  const gpu=source.replace('uniform slope:',`storage palette:[vec4;2]
compute pigmentAt(i) frame -> palette {return vec4(0.83+0.1*f32(i))}
uniform slope:`).replace('glow:f.tint.xyz*pigment','glow:f.tint.xyz*pigment*palette[1].xyz');
  const cached=once(page(enabled(gpu)),'epoch===16777215','epoch===2');
  await openPages(320,{plain:page(gpu),cached},async open=>{
    const play=async p=>{
      const frames=[],epochs=[];
      for(const k of [null,'KeyX','KeyS','KeyO','KeyN','KeyP','KeyX']){
        if(k)await key(p,k);
        const {rgba,hdr,stats}=await read(p);
        frames.push({rgba,hdr});
        epochs.push(stats.epoch);
      }
      return {frames,epochs};
    };
    const plain=await open('plain',play),result=await open('cached',play);
    assert.deepEqual(result.frames,plain.frames);
    assert.equal(new Set(result.epochs).size,2);
    for(const [i,e] of result.epochs.entries())assert.equal(e,i%2?3-result.epochs[0]:result.epochs[0]);
  });
});
