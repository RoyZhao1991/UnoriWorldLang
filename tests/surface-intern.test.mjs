import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from './util.mjs';
import {fragmentRequests} from '../runtime/render.js';
import {rasterDependencies,selectRender} from '../src/render-plan.mjs';
import {webPage} from '../src/web.mjs';

function source(second='0.375',mode='',first='0.375',extra=''){
  return `mesh Tile {
 let a=vert(vec3(0.0))
 let b=vert(vec3(1.0,0.0,0.0))
 let c=vert(vec3(0.0,1.0,0.0))
 tri(a,b,c)
}
${extra}
material A { surface(f){ return Surface{albedo:vec3(${first}),normal:f.normal} } }
material B ${mode} { surface(f){ return Surface{albedo:vec3(${second}),normal:f.normal} } }
world {
 place Tile with A at transform(vec3(0.0),NO_ROTATION,vec3(1.0))
 place Tile with B at transform(vec3(2.0,0.0,0.0),NO_ROTATION,vec3(1.0))
}`;
}
for(const release of [false,true])test('equal typed stages share colour and preserve both source batches, release='+release,()=>{
  const c=build(source(),{release});
  const {materials,batches}=c.meta;
  const [a,b]=batches.map(x=>x.mat);
  assert.notEqual(a,b);
  assert.equal(materials[b].surfaceOf,a);
  assert.deepEqual(materials[b].entry,materials[a].entry);
  assert.equal(fragmentRequests(c.meta).length,2);
  assert.equal(c.wgsl.split('fn '+materials[a].entry.fs+'(').length,2);
  const report=rasterDependencies(c.meta);
  assert.deepEqual(report.counts,{shadow:1,main:1,mirror:0,identity:0,cinema:0});
  assert.deepEqual(report.materials[a].pipelines,report.materials[b].pipelines);
  for(const pipeline of report.pipelines)assert.deepEqual(pipeline.materials,[a,b]);
  assert.equal(selectRender(report,{focus:String(b)}).pipelines.length,2);
  assert.match(webPage(c),/surfaceOf/);
});
test('distinct values, helper identities, culling, coverage and blend remain separate',()=>{
  for(const code of [source('0.37500006'),source('0.375','two_sided'),source('0.375','blend'),
    source('f.tint.x'),source('0.375','','0.375').replace('vec3(0.375)','vec3(0.375+f.world.z)'),
    source('right(f.world.x)','','left(f.world.x)','fn left(x:f32)->f32{return x*x}\nfn right(x:f32)->f32{return x+x}')]){
    const c=build(code);
    const {materials,batches}=c.meta;
    const [a,b]=batches.map(x=>x.mat);
    assert.equal(materials[b].surfaceOf,undefined);
    assert.notEqual(materials[a].entry.fs,materials[b].entry.fs);
    assert.equal(rasterDependencies(c.meta).counts.main,2);
    assert.doesNotMatch(webPage(c),/surfaceOf/);
  }
});
test('the unoptimized compiler retains a reference path',()=>{
  const c=build(source(),{opt:false});
  assert.equal(rasterDependencies(c.meta).counts.main,2);
});
