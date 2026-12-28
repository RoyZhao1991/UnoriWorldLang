import test from 'node:test';
import assert from 'node:assert/strict';
import {createCinema,residentPartitions} from '../runtime/cinema.js';
import {instanceRays} from '../runtime/ray-geometry.js';
import {instantiate} from '../wl.mjs';
import {build} from './resident-rays.mjs';

const program=build(undefined,{portable:false});
function fixture(){
  const {meta,wasm}=program,p=instantiate(program),mod=new WebAssembly.Module(wasm);
  const sections=Object.fromEntries(['vertices','indices'].map(k=>[k,WebAssembly.Module.customSections(mod,'world.'+k)[0]]));
  const {rayResidency:[a,b],layout:L}=meta;
  const pages={levels:new Uint8Array(meta.meshes.length),used:new Uint8Array(meta.meshes.length)};
  p.init();
  return (i,j,cool=false)=>{
    p.i32[meta.state['mirror-resident.cool'].addr/4]=+cool;
    p.view(0,640,360);
    pages.levels[a]=i;pages.levels[b]=j;
    return instanceRays(meta,sections,p.f32,p.i32,meta.nStatic+p.i32[L.n_dyn.addr/4],null,pages);
  };
}
async function create(meta){
  const writes=[];
  const dev={createBuffer:x=>x,createBindGroupLayout(){},createBindGroup(){},createPipelineLayout(){},
    createRenderPipelineAsync:async()=>({}),createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),
    queue:{writeBuffer:(_b,_offset,data)=>writes.push(Buffer.from(data.slice().buffer))}};
  const cine=await createCinema({meta,dev,B:{insts:{size:4096}},needed:[],dirty(){}});
  return {stats:cine.api.stats,upload(list){
    writes.length=0;
    cine.syncGeometry(list);
    assert.equal(writes.length,2);
    return writes.slice();
  }};
}

test('recalled rough and plain mirror partitions send exactly the same geometry and materials as new builds',async t=>{
  for(const k of ['GPUShaderStage','GPUBufferUsage','GPUTextureUsage'])if(!globalThis[k]){
    globalThis[k]={};t.after(()=>{delete globalThis[k]});
  }
  for(const extra of [{},{reflectionBounces:2,rayRoughSamples:2,rayMediumDepth:2,reflectionLayers:2}]){
    const collect=fixture(),meta={...program.meta,cinema:{...program.meta.cinema,...extra}};
    const renderer=await create(meta);
    let initial;
    for(const [a,b,cool] of [[0,0],[1,0],[0,1],[1,1],[0,0,true],[0,1,true],[1,0,true],[0,0]]){
      const list=collect(a,b,cool);
      const current=renderer.upload(list),expected=(await create(meta)).upload(list);
      for(let k=0;k<2;k++)assert.ok(current[k].equals(expected[k]),'buffer '+k);
      initial??=current;
      if(!a&&!b)for(let k=0;k<2;k++)assert.equal(current[k].equals(initial[k]),!cool);
    }
    assert.equal(renderer.stats.rayPlanHits,4);
    assert.equal(renderer.stats.rayPartitions,4);
    assert.equal(renderer.stats.rayPlanBytes,83040);
  }
});
test('exact layout keys, current attributes and pose words, bounded eviction and checkpoint clearing',()=>{
  const stats={},plans=residentPartitions(stats,true,2*56);
  const item={
    pose:new Int32Array(11),indices:new Uint16Array([0,1,2]),
    positions:new Float32Array([0,0,0,1,0,0,0,1,0]),radiance:[1,0,0]
  };
  const list=[item],order=new Uint32Array([16]);
  const store=()=>plans.remember(list,order,{rows:new Float32Array(32).fill(1),limit:10});
  const read=()=>plans.recall(list);
  store();assert.equal(stats.rayPlanBytes,56);
  for(let i=0;i<11;i++){
    item.pose[i]=1;assert.equal(read(),undefined);item.pose[i]=0;
  }
  item.material=3;assert.equal(read(),undefined);delete item.material;
  item.indices=new Uint16Array([1,0,1,2]).subarray(1);assert.equal(read(),undefined);
  item.indices=new Uint16Array([0,1,2]);
  item.radiance=[0,4,3];
  assert.deepEqual(Array.from(read().rows.slice(28,31)),[0,4,3]);
  item.pose[0]=1;store();assert.equal(stats.rayPlanBytes,112);
  item.pose[0]=0;assert.ok(read());
  item.pose[0]=2;store();assert.equal(stats.rayPlanBytes,112);
  item.pose[0]=1;assert.equal(read(),undefined);
  item.pose[0]=0;assert.ok(read());
  plans.clear();assert.equal(read(),undefined);assert.equal(stats.rayPlanBytes,0);
  const small=residentPartitions(stats,true,55);
  small.remember(list,order,{});
  assert.equal(stats.rayPlanBytes,0);
});
