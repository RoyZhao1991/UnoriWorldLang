import assert from 'node:assert/strict';
import test from 'node:test';
import {build,source,reference} from './patch-rays.mjs';
import {instantiate} from '../wl.mjs';
import {webPage} from '../src/web.mjs';
import {instanceRays} from '../runtime/ray-geometry.js';
import {geometryPages} from '../runtime/render.js';

const indexed=source.replace('Fold[2]','Fold[7]').replace('Fold[variant]','Fold[2]').replace('Fold[1-variant]','Fold[6]');
test('only reachable formula variants generate CPU sources, including correct constant folding and dynamic indexing',()=>{
  for(const release of [false,true]){
    const c=build(indexed,{release});
    const ids=m=>m.rayPatches.map(id=>m.meshes[id].variant);
    assert.ok(c.proof.ok);
    assert.deepEqual(ids(c.meta),[2,6]);
    assert.deepEqual(c.meta.meshes.filter(m=>m.grids&&m.ray).map(m=>m.variant),[2,6]);
    const page=webPage(c);
    assert.doesNotMatch(page,/patchrays:|import \{decodeOct/);
    assert.match(page,/function decodeOct/);
    const plain=build(reference(source),{release});
    assert.equal(plain.meta.rayPatches,undefined);
    assert.doesNotMatch(webPage(plain),/rayReadbackPeak|function decodeOct/);
    const both=build(indexed.replace('Fold[2]','Fold[1+1]').replace('Fold[6]','Fold[1+1]'),{release});
    assert.deepEqual(ids(both.meta),[2]);
    const dynamic=build(indexed.replace('Fold[2]','Fold[variant]'),{release});
    assert.deepEqual(ids(dynamic.meta),[0,1,2,3,4,5,6]);
    const dead=build(indexed+'\nfn unused(){draw Fold[4] with Foil at Transform{} radiance vec3(0.2)}',{release});
    assert.deepEqual(ids(dead.meta),[2,6]);
  }
});
test('formula views cannot reinterpret global source bytes, exceed ray capacity or bypass total CPU accounting',()=>{
  const c=build(source,{portable:false}),{meta}=c,L=meta.layout;
  const p=instantiate(c);p.init();p.view(0,640,360);
  const mod=new WebAssembly.Module(c.wasm);
  const sections=Object.fromEntries(['vertices','indices','parents'].map(k=>[k,WebAssembly.Module.customSections(mod,'world.'+k)[0]]));
  const count=meta.nStatic+p.i32[L.n_dyn.addr/4];
  const rays=(m,sources)=>instanceRays(m,sections,p.f32,p.i32,count,null,null,sources);
  assert.throws(()=>rays(meta),/Missing secondary patch grid/);
  const grid={points:new Float32Array(96),normals:new Float32Array(36),indices:new Uint16Array(18)};
  const sources=new Map(meta.rayPatches.map(id=>[id,grid]));
  const tight={...meta,cinema:{...meta.cinema,rayTriangles:13}};
  assert.throws(()=>rays(tight,sources),/14 triangles.*13/);
  assert.deepEqual(rays(meta,sources).map(m=>m.indices.length),[6,18,18]);
  const pool=budget=>geometryPages({limits:{maxBufferSize:2**22}},{...meta,universe:{geometryHostBytes:budget}},
    sections,new Int32Array(L.count.words),p.i32,1092);
  assert.equal(pool(9686).stats.hostBytes,9686);
  assert.throws(()=>pool(9685),/9686 host bytes.*9685/);
});
test('reside stays limited to indexed meshes and unsupported displaced formulas are rejected',()=>{
  assert.throws(()=>build(source+'\nstate want:[bool;2]=[true;2]\nstate ready:[i32;2]=[0;2]\nreside Fold when want -> ready'),/E0265/);
  const move=source.replace('varying(v)','displace(v){return v.normal*0.1}\n  varying(v)');
  assert.throws(()=>build(move),/E0266.*without displacement/);
  assert.throws(()=>build(move.replace(' radiance light','')),/E0254/);
});
