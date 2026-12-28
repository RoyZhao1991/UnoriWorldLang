import assert from 'node:assert/strict';
import test from 'node:test';
import {build,unowned,triangles} from './resident-rays.mjs';
import {instantiate} from '../wl.mjs';
import {geometryPages} from '../runtime/render.js';
import {instanceRays} from '../runtime/ray-geometry.js';
import {webPage} from '../src/web.mjs';

test('only owned multi-level secondary regions may leave the base module',()=>{
  for(const release of [true,false]){
    const c=build(undefined,{release}),plain=build(unowned,{release});
    assert.equal(c.proof.ok,true);
    assert.equal(plain.meta.rayResidency,undefined);
    assert.deepEqual(plain.streaming().parts,[]);
    assert.doesNotMatch(webPage(plain),/rayPages|residerays:/);
    const ids=c.meta.residency.flatMap(x=>x.ids);
    assert.deepEqual(c.meta.rayResidency,ids);
    assert.deepEqual(c.streaming().parts.map(x=>x.id),ids);
    assert.equal(ids.length,2);
    assert.doesNotMatch(webPage(c),/residerays:/);
    for(const id of ids)assert.ok(c.meta.meshes[id].ray);
  }
  const c=build(undefined,{noLod:true});
  assert.equal(c.meta.rayResidency,undefined);
  assert.deepEqual(c.streaming().parts,[]);
});

function setup(t,edit){
  const old=globalThis.GPUBufferUsage;
  globalThis.GPUBufferUsage={VERTEX:1,INDEX:2,COPY_DST:4};
  t.after(()=>{if(old)globalThis.GPUBufferUsage=old;else delete globalThis.GPUBufferUsage;});
  const dev={limits:{maxBufferSize:2**22},createBuffer({size}){
    const data=new ArrayBuffer(size);
    return {size,data,getMappedRange:()=>data,unmap(){},destroy(){}};
  },queue:{writeBuffer:(target,k,src,i,n)=>new Uint8Array(target.data).set(new Uint8Array(src,i,n),k)}};
  const c=build(edit,{portable:false}),meta=c.meta,L=meta.layout;
  const p=instantiate(c),{i32,f32}=p;
  p.init();p.view(0,640,360);
  const mod=new WebAssembly.Module(c.wasm);
  const sections=Object.fromEntries(['indices','vertices','parents'].map(k=>[k,WebAssembly.Module.customSections(mod,'world.'+k)[0]]));
  const counts=i32.subarray(L.count.addr/4,L.count.addr/4+L.count.words);
  const pool=geometryPages(dev,meta,sections,counts,i32);
  const collect=()=>instanceRays(meta,sections,f32,i32,meta.nStatic+i32[L.n_dyn.addr/4],null,pool.rayPages);
  return {pool,meta,sections,p,collect,dev,counts};
}
test('full Wasm and paged geometry share the pin decision, including failed uploads and camera overrides',t=>{
  const {pool,meta,sections,p,collect,dev,counts}=setup(t);
  const [a,b]=meta.rayResidency,rg=pool.rayPages;
  const slot=meta.batches.findIndex(x=>x.mesh===a)*meta.lodLevels;
  const verify=(levels,want)=>{
    assert.deepEqual([rg.levels[a],rg.levels[b]],levels);
    assert.deepEqual(p.state('mirror-resident.status'),want);
    const rays=collect();
    assert.equal(rays.length,3);
    assert.equal(rays.reduce((n,r)=>n+r.indices.length/3,0),triangles(levels));
    for(const [i,id] of [a,b].entries()){
      const [start,n]=meta.meshes[id].lods[levels[i]];
      const r=rays[i+1];
      assert.equal(r.indices.byteOffset,start*r.indices.BYTES_PER_ELEMENT);
      assert.equal(r.indices.length,n);
      assert.ok(r.indices.some(x=>x>0));
      assert.equal(r.material!==undefined,!i);
    }
    rg.dirty=false;
  };
  pool.prepare();verify([0,1],[2,0]);
  p.i32[meta.residency[0].want/4]=0;
  const alloc=dev.createBuffer;
  dev.createBuffer=()=>{throw Error('allocation rejected')};
  assert.throws(()=>pool.prepare(false),/allocation rejected/);
  assert.equal(rg.levels[a],0);
  dev.createBuffer=alloc;
  pool.prepare(false);assert.equal(rg.dirty,true);verify([1,1],[0,0]);
  counts[slot]=1;
  pool.prepare();assert.equal(rg.dirty,true);verify([0,1],[0,0]);
  p.i32[meta.residency[0].want/4]=1;
  pool.prepare(false);assert.equal(rg.dirty,false);verify([0,1],[2,0]);
  sections.detail={available:id=>id!==a};
  pool.prepare();assert.equal(rg.dirty,true);verify([1,1],[1,0]);
  sections.detail.failed=id=>id===a;
  pool.prepare();assert.equal(rg.dirty,false);verify([1,1],[-1,0]);
});
test('ray capacity reserves the full authored triangle count before any fine page arrives',t=>{
  const {pool,collect}=setup(t,s=>s.replace('4096','3433').replace('[true,false]','[false,false]'));
  pool.prepare();
  assert.throws(collect,/3434 triangles, cinema.rayTriangles limit 3433/);
});
test('decoded bytes alone do not override the GPU geometry budget',t=>{
  const {pool,p,collect}=setup(t,s=>s.replace('adaptive:false','adaptive:false,geometryBytes:4096'));
  pool.prepare();
  assert.deepEqual(p.state('mirror-resident.status'),[-2,0]);
  assert.equal(collect().reduce((n,r)=>n+r.indices.length/3,0),triangles([1,1]));
});
