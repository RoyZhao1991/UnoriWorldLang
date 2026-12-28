import test from 'node:test';
import assert from 'node:assert/strict';
import {createCinema} from '../runtime/cinema.js';
import {instanceRays} from '../runtime/ray-geometry.js';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';
import {ROOT,rng} from './util.mjs';

const c=compile(ROOT+'/acceptance/07/mirror-focus.wl');
function scene(){
  const {meta,wasm}=c,p=instantiate(c),mod=new WebAssembly.Module(wasm);
  const sections=Object.fromEntries(['vertices','indices'].map(k=>
    [k,WebAssembly.Module.customSections(mod,'world.'+k)[0]]));
  p.init();
  p.view(0,320,180);
  return instanceRays(meta,sections,p.f32,p.i32,meta.nStatic+p.i32[meta.layout.n_dyn.addr/4]);
}

// Intercept the real CPU geometry builder's writes, without a graphics device.
async function renderer(t,groups,area=false,extra={},options={}){
  for(const k of ['GPUShaderStage','GPUBufferUsage','GPUTextureUsage'])if(!globalThis[k]){
    globalThis[k]={};t.after(()=>{delete globalThis[k]});
  }
  const meta={...c.meta,rayLeafGroups:groups,rayForkArea:area,...extra,
    cinema:{...c.meta.cinema,rayTriangles:128,...options}};
  const writes=[];
  const dev={limits:{minUniformBufferOffsetAlignment:256},createBuffer:b=>b,
    createBindGroupLayout(){},createBindGroup(){},createPipelineLayout(){},
    createRenderPipelineAsync:async()=>({}),createComputePipelineAsync:async()=>({}),
    createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),
    queue:{writeBuffer(b,offset,data){assert.ok(data.byteLength+offset<=b.size);writes.push(data.slice())}}};
  const cine=await createCinema({meta,dev,B:{insts:{size:4096}},needed:[],dirty(){}});
  return {cine,stats:cine.api.stats,upload(list){
    writes.length=0;
    cine.syncGeometry(list);
    const rows=writes.pop();
    assert.equal(rows[0]*16,rows.length);
    assert.equal(cine.api.stats.rayTriangles,list.reduce((n,m)=>n+m.indices.length/3,0));
    return {rows,writes};
  }};
}

// Compare the entire ordered candidate stream. Shrink the distance limit
// at selected leaves to model closer hits without depending on any one
// triangle intersection implementation. Include shared edges, signed zeros
// and rays parallel to a box that start exactly on its boundary.
function candidates(rows,p,d,shrink){
  const f=Math.fround,result=[];
  let best=1e12;
  for(let k=1;k<rows[0];){
    const at=16*k++;
    if(rows[at+15]){
      const rank=rows[at+3];
      result.push(rank);
      if(shrink)best=Math.min(best,rank%7);
      continue;
    }
    let near=0,far=best;
    for(let i=0;i<3;i++){
      const a=rows[at+i],b=rows[at+4+i];
      if(!d[i]){
        if(p[i]<a||p[i]>b){near=1;far=0;break;}
        continue;
      }
      const inv=f(1/d[i]),lo=f(f(a-p[i])*inv),hi=f(f(b-p[i])*inv);
      near=Math.max(near,Math.min(lo,hi));
      far=Math.min(far,Math.max(lo,hi));
    }
    if(near>far){
      const end=rows[at+3];
      assert.ok(k<end&&end<=rows[0]);
      k=end;
    }
  }
  return result;
}

function leaves(rows){
  const result=[];
  for(let i=16;i<rows.length;i+=16)if(rows[i+15])result.push(rows.slice(i,i+16));
  return result;
}
function compare(a,b){
  assert.deepEqual(a.writes,b.writes);
  assert.deepEqual(leaves(a.rows),leaves(b.rows));
  const rand=rng(314159),dirs=[[0,-0,1],[1,0,0],[0,-1,0],[.6,0,-.8],[1e-21,1,0]];
  const vector=()=>Array.from({length:3},()=>Math.fround(rand()*2-1));
  const origins=leaves(a.rows).map(row=>row.slice(0,3));
  for(let i=0;i<256;i++){
    const p=origins[i%origins.length]??[0,0,0];
    const x=i%2?p:p.map((v,j)=>v+vector()[j]);
    const d=i%3?dirs[i%dirs.length]:vector();
    for(const shrink of [false,true])
      assert.deepEqual(candidates(a.rows,x,d,shrink),candidates(b.rows,x,d,shrink));
  }
}

for(const area of [false,true])test('07.03 small subtree folding preserves candidate order and restore ('+(area?'area':'median')+')',async t=>{
  const a=await renderer(t,false,area),b=await renderer(t,true,area);
  const list=scene();
  const ordinary=a.upload(list),small=b.upload(list);
  compare(ordinary,small);
  assert.ok(b.stats.rayPrunedNodes>0);
  assert.equal(small.rows.length+16*b.stats.rayPrunedNodes,ordinary.rows.length);
  const checkpoint=b.cine.api.save();
  const rand=rng(771);
  for(const n of [0,1,2,3,4,5,7,13,18,27,31,32,33,128,128]){
    const positions=Float32Array.from({length:9*n},()=>rand()*12-6);
    const meshes=n?[{positions,indices:Uint16Array.from({length:3*n},(_,k)=>k),radiance:[0,1,2]}]:[];
    const before=a.upload(meshes),after=b.upload(meshes);
    if(n<4||n>=128||(!area&&n>32))assert.deepEqual(before,after);
    else{
      compare(before,after);
      assert.ok(after.rows.length<=before.rows.length);
    }
  }
  assert.equal(b.stats.rayReuses,1);
  assert.ok(b.stats.rayCacheBytes>0);
  assert.throws(()=>b.upload(Array(9).fill(list).flat()),/capacity/);
  b.cine.api.load(checkpoint);
  assert.equal(b.cine.geometryReady,false);
  assert.equal(b.stats.rayCacheBytes,0);
  assert.deepEqual(b.upload(list),small);
});

test('07.03 repeated large boxes retain triangle ranks, boundaries and distance cuts',async t=>{
  const a=await renderer(t,false,true),b=await renderer(t,true,true);
  const positions=Float32Array.of(-1,-1,0, 1,-1,0, 0,1,0);
  for(const n of [33,40,65,127]){
    const list=[{positions,indices:Uint16Array.from({length:3*n},(_,k)=>k%3),radiance:[0,1,2]}];
    const full=a.upload(list),folded=b.upload(list);
    compare(full,folded);
    assert.ok(folded.rows.length<full.rows.length);
  }
});

test('07.03 node consumers retain their original buffers even when grouping is requested',async t=>{
  const list=scene();
  for(const [extra,options] of [
    [{rayResidency:[1]},{}],[{rayDeform:{ids:[0,1,2],displaced:[0,1,2]}},{}],
    [{},{rayRoughSamples:4}],[{},{rayScatterSteps:2}],[{},{rayOriginSolids:1}],
    [{},{rayHitCache:true}],[{cloud:{count:2}},{rayCloud:true}]
  ]){
    const a=await renderer(t,false,false,extra,options),b=await renderer(t,true,false,extra,options);
    assert.deepEqual(a.upload(list),b.upload(list));
    assert.equal(b.stats.rayPrunedNodes,0);
  }
  for(const groups of [false,true]){
    const page=webPage({...c,meta:{...c.meta,rayLeafGroups:groups}});
    assert.equal(page.includes('rayPrunedNodes'),groups);
    assert.ok(!page.includes('leafgroups:'));
  }
});
