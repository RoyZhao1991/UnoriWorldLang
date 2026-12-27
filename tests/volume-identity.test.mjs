import test from 'node:test';
import assert from 'node:assert/strict';
import {mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {instanceRays,topologyCache} from '../runtime/ray-geometry.js';

// Each static grid is split spatially. Intervening opaque placements make
// the source ordinal independent of material and the final BVH ordering.
// The grid exercises identity only. No optical path is evaluated here.
const scene=`use waves from "std/waves"
use s from "std/stock"
cinema {rayMaterials:true,rayMedia:true,rayMediumDepth:2,reflectionLayers:4,rayTriangles:16384}
mesh Grid {waves.tile(43,0.08)}
material Glass medium two_sided {surface(f){return Medium{normal:f.normal,boundary:true,ior:1.5}}}
material Stone {surface(f){return Surface{normal:f.normal,albedo:vec3(0.4)}}}
state swap:bool=false
on tick(_dt){swap=!swap}
world{
  place Grid with Glass at translate(vec3(32.0,0.0,0.0))
  for i in 0..16{place s.Block with Stone at translate(vec3(f32(i),0.0,0.0))}
  place Grid with Glass at translate(vec3(-32.0,0.0,0.0))
  place Grid with Glass at translate(vec3(64.0,0.0,0.0)) radiance vec3(2.0,0.25,0.75)
}
on view(_a){
  camera{eye:vec3(0.0,2.0,6.0),look:vec3(0.0)}
  draw s.Block with Glass at translate(vec3(0.0,0.0,3.0))
  if swap{
    draw s.Block with Glass at translate(vec3(0.0,0.0,6.0)) radiance vec3(1.0,0.5,0.125)
  }else{
    draw s.Block with Glass at translate(vec3(0.0,0.0,6.0))
  }
  draw s.Block with Glass at translate(vec3(0.0,0.0,9.0))
}`;

test('07.03 regional siblings keep the original source placement and never alias dynamic glass',()=>{
  const c=compile(mem,{...src(scene),portable:true,release:true});
  const mod=new WebAssembly.Module(c.wasm);
  const section=name=>WebAssembly.Module.customSections(mod,'world.'+name)[0];
  const meta=JSON.parse(new TextDecoder().decode(section('meta')));
  const sections={vertices:section('vertices'),indices:section('indices')};
  const p=instantiate(c);p.init();
  assert.equal(meta.sourceInstances,19);
  assert.equal(meta.clusters.length,1);
  const regions=meta.clusters[0].regions;
  assert.ok(regions.length>1);
  assert.equal(meta.nStatic,16+3*regions.length);
  const L=meta.layout,slot=L.ray_colors.addr>>2,start=L.insts.addr>>2;
  const color=i=>Array.from(p.f32.subarray(slot+4*i,slot+4*i+4));
  const byX=new Map([[32,1],[-32,18],[64,null]]);
  for(const swap of [false,true,false]){
    p.view(0,320,180);
    const count=meta.nStatic+p.i32[L.n_dyn.addr>>2];
    assert.equal(count,meta.nStatic+3);
    const rays=instanceRays(meta,sections,p.f32,p.i32,count);
    assert.equal(rays.length,count);
    const groups=new Map([...byX.keys()].map(x=>[x,[]]));
    for(let i=0;i<meta.nStatic;i++){
      const x=p.f32[start+16*i],batch=meta.batches[p.i32[start+16*i+3]];
      const r=rays[i];
      if(!byX.has(x)){
        assert.equal(meta.materials[batch.mat].medium,undefined);
        assert.deepEqual(color(i),[0,0,0,2]);
        assert.equal(r.volume,0);
        continue;
      }
      groups.get(x).push(batch.mesh);
      const owner=byX.get(x);
      if(owner===null){
        assert.deepEqual(color(i),[2,.25,.75,1]);
        assert.deepEqual(r.radiance,[2,.25,.75]);
        assert.equal(r.material,undefined);assert.equal(r.volume,undefined);
      }else{
        assert.deepEqual(color(i),[owner,0,0,2]);
        assert.equal(r.volume,owner);
        assert.equal(r.material,rays[meta.nStatic].material);
      }
    }
    for(const meshes of groups.values())assert.deepEqual(meshes.sort((a,b)=>a-b),[...regions].sort((a,b)=>a-b));
    for(let j=0;j<3;j++){
      const i=meta.nStatic+j,r=rays[i];
      if(swap&&j===1){
        assert.deepEqual(color(i),[1,.5,.125,1]);
        assert.deepEqual(r.radiance,[1,.5,.125]);
        assert.equal(r.material,undefined);assert.equal(r.volume,undefined);
      }else{
        assert.deepEqual(color(i),[i+1,0,0,2]);
        assert.equal(r.volume,i+1);
        assert.equal(r.material,rays[meta.nStatic].material);
        assert.equal(meta.materials[r.material].medium,'layer');
      }
    }
    p.tick();
  }
});

// Flattened preorder, with two triangles per glass instance. Distribute
// both instances across the tree so source, leaf and corner orders differ.
test('07.03 equal-count BVH refits move every volume with its own faces and retain explicit blue radiance',()=>{
  const rows=new Float32Array(10*16),corners=new Float32Array(4*28);
  rows.set([10,1]);
  for(const k of [1,2,5,7])rows.set([-40,-40,-40,k===2?5:10,40,40,40],16*k);
  const order=new Uint32Array([9,3,8,6,4].map(i=>16*i));
  const slots=[3,0,2,1];
  for(const [face,k] of order.entries()){
    rows[k+3]=face;
    rows[k+13]=slots[face]??0;
    rows[k+14]=-1;
    rows[k+15]=face<4?2:1;
  }
  const pane=(x,volume)=>({
    material:7,volume,tint:[x,.25,.75,1],
    positions:new Float32Array([x,0,0,x+1,0,0,x+1,1,0,x,1,0]),
    indices:new Uint16Array([0,1,2,2,3,0]),
    attributes:Float32Array.from({length:32},(_,i)=>x*32+i)
  });
  const a=pane(3,11),b=pane(6,23);
  const lamp={positions:new Float32Array([1,2,0,2,2,0,1,3,0]),indices:[0,1,2],radiance:[2,.5,.875]};
  const cache=topologyCache([a,b,lamp],rows,corners,order,true);
  function check(first,second){
    assert.equal(cache.update([first,second,lamp]),true);
    for(const [face,slot] of slots.entries()){
      const k=order[face],item=face<2?first:second;
      const vertex=item.indices[3*(face%2)];
      assert.equal(rows[k+3],face);
      assert.equal(rows[k],item.positions[vertex*3]);
      assert.deepEqual([...rows.slice(k+12,k+16)],[7,slot,item.volume??0,2]);
      assert.equal(corners[slot*28],item.attributes[vertex*8]);
      assert.deepEqual([...corners.slice(slot*28+24,slot*28+28)],item.tint);
    }
    const k=order[4];
    assert.deepEqual([...rows.slice(k+12,k+16)],[...lamp.radiance,1]);
  }
  check(a,b);
  lamp.radiance=[.125,1,4];
  check(b,a);
  // Keep the same geometry and material. Only the owners change.
  b.volume=31;
  delete a.volume;
  check(b,a);
});
