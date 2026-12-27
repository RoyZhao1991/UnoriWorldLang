import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog} from '../src/catalog.mjs';
import {build,diagnose,VIEW} from './util.mjs';

const media='rayMaterials:true,rayMedia:true,reflectionLayers:4';
const solids=media+',rayMediumDepth:2';
const cinema=opts=>'cinema {'+opts+'}';
const check=opts=>diagnose(cinema(opts)+VIEW);

function reject(opts,span,message){
  const ds=check(opts);
  assert.equal(ds.length,1,JSON.stringify(ds));
  const [d]=ds;
  assert.deepEqual([d.code,d.severity,d.line,d.endLine],['E0260','error',1,1]);
  assert.equal(cinema(opts).slice(d.col-1,d.endCol-1),span);
  assert.match(d.message,message);
}

test('07.03 rayOriginSolids accepts only unitless integer literals from 1 to 32',()=>{
  const prefix=solids+',rayOriginSolids:';
  for(const value of ['1','2','17','32','0x20'])assert.deepEqual(check(prefix+value),[]);
  for(const bad of ['-1','0','33','0x21','1.0','2.5','2e0','2s','2m','4hz','2000ms','true','false','null','"2"','[2]','{}'])
    reject(prefix+bad,bad,/rayOriginSolids expects an integer literal in 1\.\.32/);
  assert.match(check(prefix+'budget')[0].message,/expected a literal/);
});

test('07.03 the origin candidate limit and the depth of occupied media are independent',()=>{
  for(const depth of [1,2,8])for(const count of [1,3,32]){
    const limit='rayOriginSolids:'+count;
    const options=media+',rayMediumDepth:'+depth;
    assert.deepEqual(check(limit+','+options),[]);
    assert.deepEqual(check(options+','+limit+',reflectionBounces:1'),[]);
    if(depth>=2)
      assert.deepEqual(check(options+','+limit+',rayOverlap:true,rayRoughSamples:4,reflectionBounces:3,reflectionBranches:2'),[]);
  }
  reject(media+',rayOriginSolids:32,rayMediumDepth:1,rayOverlap:true','true',/rayOverlap requires rayMediumDepth in 2\.\.8/);
});

test('07.03 invalid origin prerequisites report the specific value without duplicate errors',()=>{
  const limit='rayOriginSolids:7';
  for(const rest of ['',','+media,',rayMaterials:true,reflectionBounces:2'])
    reject(limit+rest,'7',/rayOriginSolids requires rayMediumDepth in 1\.\.8/);
  reject('rayOriginSolids:0','0',/rayOriginSolids expects/);
  for(const bad of ['0','9','2.0','2m','true','null'])
    reject(media+','+limit+',rayMediumDepth:'+bad,bad,/rayMediumDepth expects an integer literal/);
  const opts=solids+','+limit;
  reject(opts.replace('rayMedia:true','rayMedia:false'),'2',/rayMediumDepth requires rayMedia:true/);
  reject(opts.replace('rayMaterials:true','rayMaterials:false'),'4',/reflectionLayers requires rayMaterials:true/);
  reject(opts.replace('reflectionLayers:4,',''),'true',/rayMedia requires .*reflectionLayers/);
  reject(opts+',rayTriangles:0','0',/rayTriangles must be positive/);
});

test('07.03 the origin probe is discoverable in both languages with its own budget and omission rule',()=>{
  const [entry]=catalog('cinema.rayOriginSolids');
  assert.equal(entry.id,'cinema.rayOriginSolids');
  for(const key of ['rayOriginSolids','origin solids','origin probe','mirror inside glass','起点介质','起点探针','反射起点'])
    assert.deepEqual(catalog(key),[entry]);
  assert.equal(entry.example,'acceptance/07/mirror-origin.wl');
  assert.deepEqual(diagnose(entry.use+VIEW),[]);
  assert.ok(catalog('cinema')[0].exports.some(e=>e.signature===entry.use));
  const {type,default:def,minimum,maximum,help}=entry.fields.rayOriginSolids;
  assert.deepEqual([type,def,minimum,maximum],['i32','omitted',1,32]);
  assert.match(entry.description,/rayMediumDepth in 1\.\.8.*through the eye up to the ray limit/);
  assert.match(help,/placement.*once.*blocks the path.*rayMediumDepth.*rayOverlap:true.*air/);
  assert.match(catalog('rayMediumDepth')[0].fields.rayMediumDepth.help,/rayOriginSolids/);
  assert.match(catalog('Medium')[0].description,/rayOriginSolids/);
});

test('07.03 portable programs preserve an explicit origin budget without inserting one into old programs',()=>{
  const scene=opts=>`use s from "std/stock"
${cinema(opts)}
material Glass medium two_sided {surface(f){return Medium{normal:f.normal,boundary:true,ior:1.5}}}
material Mirror {surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}}
world {
  place s.Panel with Mirror at Transform{}
  place s.Block with Glass at Transform{scale:vec3(3.0)}
}`;
  for(const release of [false,true])for(const count of [undefined,1,32]){
    const options=solids+(count===undefined?'':',rayOriginSolids:'+count);
    const c=build(scene(options),{portable:true,release,opt:release});
    const [section]=WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.meta');
    const meta=JSON.parse(new TextDecoder().decode(section));
    assert.deepEqual(meta.cinema,c.meta.cinema);
    assert.ok(meta.rayMedia&&meta.rayShader);
    assert.equal(meta.cinema.rayMediumDepth,2);
    assert.equal(Object.hasOwn(meta.cinema,'rayOriginSolids'),count!==undefined);
    assert.equal(meta.cinema.rayOriginSolids,count);
  }
});
