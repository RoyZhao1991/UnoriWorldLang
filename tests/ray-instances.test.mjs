import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {build} from './util.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {instanceRays} from '../runtime/ray-geometry.js';

test('secondary colors retain placement order and full-precision rigid poses in optimized and reference Wasm',()=>{
  for(const opt of [true,false]){
    const c=compile(new URL('../acceptance/07/mesh-reflection.wl',import.meta.url).pathname,{opt,verify:validate});
    if(opt)assert.equal(c.proof.ok,true);
    const p=instantiate(c),module=new WebAssembly.Module(c.wasm);p.init();
    const sections=Object.fromEntries(['indices','vertices'].map(k=>[k,WebAssembly.Module.customSections(module,'world.'+k)[0]]));
    const collect=()=>{p.view(0,320,180);return instanceRays(c.meta,sections,p.f32,p.i32,c.meta.nStatic+p.i32[c.meta.layout.n_dyn.addr/4])};
    const meshes=collect();assert.deepEqual(meshes.map(m=>m.indices.length).sort((a,b)=>a-b),[36,156]);
    assert.equal(meshes.find(m=>m.indices.length===36).radiance[0],1);
    const bounds=()=>{const m=collect().find(o=>o.indices.length===156);return [0,1].map(k=>Math.max(...m.positions.filter((_,i)=>i%3===k)))};
    const before=bounds();p.f32[c.meta.state['mesh-reflection.turn'].addr/4]=Math.PI/2;
    const after=bounds();
    assert.ok(Math.abs(before[0]-.36)<1e-5&&Math.abs(before[1]-1)<1e-5);
    assert.ok(Math.abs(after[0]-1)<1e-5&&Math.abs(after[1]-.36)<1e-5);
  }
});
test('invalid ray and color declarations cannot silently alter the display',()=>{
  const draw='use s from "std/stock"\nworld{place s.Panel with s.Lamp at Transform{} radiance vec3(1.0)}';
  for(const opts of ['','cinema {rayTriangles:0}\n'])assert.throws(()=>build(opts+draw),/E0266/);
  assert.throws(()=>build('cinema {reflection:1.0}\n'+draw.replace('radiance vec3','radiance vec4')),/vec3/);
  assert.throws(()=>build('cinema {reflection:1.0}\nmesh Empty{let a=vert(vec3(0.0));tri(a,a,a)}\n'+draw.replace('s.Panel','Empty')),/E0266.*nondegenerate/);
  for(const s of ['gamut:"unknown"','curve:"unknown"','headroom:0.9','headroom:17','headroom:"high"']){
    assert.throws(()=>build('cinema {'+s+'}'),/E0260/);
  }
  assert.equal(build('sky(_d){return vec3(1.0)}').meta.emptyDepth,true);
  assert.ok(!build('cinema {gi:0.5}').meta.emptyDepth);
  assert.ok(!build(draw.split(' radiance')[0]+'}').meta.emptyDepth);
});
