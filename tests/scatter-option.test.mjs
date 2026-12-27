import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog} from '../src/catalog.mjs';
import {build,diagnose,VIEW} from './util.mjs';

const media='rayMaterials:true,rayMedia:true,reflectionLayers:4';
const solids=media+',rayMediumDepth:2';
const check=opts=>diagnose('cinema {'+opts+'}'+VIEW);

function reject(opts,span,message){
  const ds=check(opts);
  assert.equal(ds.length,1,JSON.stringify(ds));
  const [d]=ds;
  assert.deepEqual([d.code,d.severity,d.line,d.endLine],['E0260','error',1,1]);
  assert.equal(('cinema {'+opts+'}').slice(d.col-1,d.endCol-1),span);
  assert.match(d.message,message);
}

test('07.03 rayScatterSteps accepts unitless integer literals from 1 to 32',()=>{
  const prefix=solids+',rayScatterSteps:';
  for(const steps of ['1','7','32','0x20'])assert.deepEqual(check(prefix+steps),[]);
  for(const bad of ['0','-1','33','0x21','1.0','1.2','3e0','1m','2s','4hz','2000ms','true','false','null','"4"','[4]','{}'])
    reject(prefix+bad,bad,/rayScatterSteps expects an integer literal in 1\.\.32/);
  assert.match(check(prefix+'count')[0].message,/expected a literal/);
});

test('07.03 midpoint count is independent of origin, depth, layer and path budgets',()=>{
  for(const depth of [1,2,8])for(const count of [1,32]){
    const step='rayScatterSteps:'+count;
    const opts='rayMediumDepth:'+depth+','+media;
    assert.deepEqual(check(step+','+opts),[]);
    assert.deepEqual(check(opts+','+step+',rayOriginSolids:1,reflectionBounces:1'),[]);
    if(depth>=2)assert.deepEqual(check(opts+','+step+',rayOverlap:true,rayOriginSolids:32,'+
      'rayRoughSamples:2,reflectionBounces:3,reflectionBranches:1'),[]);
  }
});

test('07.03 scattering reports each invalid prerequisite at its own literal',()=>{
  const step='rayScatterSteps:5';
  for(const suffix of ['',','+media,',rayMaterials:true,reflectionBounces:2'])
    reject(step+suffix,'5',/rayScatterSteps requires rayMediumDepth in 1\.\.8/);
  reject('rayScatterSteps:0','0',/rayScatterSteps expects/);
  for(const bad of ['0','9','2.0','2m','false','null'])
    reject(step+','+media+',rayMediumDepth:'+bad,bad,/rayMediumDepth expects an integer literal/);
  const opts=solids+','+step;
  reject(opts.replace('rayMedia:true','rayMedia:false'),'2',/rayMediumDepth requires rayMedia:true/);
  reject(opts.replace('rayMaterials:true','rayMaterials:false'),'4',/reflectionLayers requires rayMaterials:true/);
  reject(opts.replace('reflectionLayers:4,',''),'true',/rayMedia requires .*reflectionLayers/);
  reject(opts+',rayTriangles:0','0',/rayTriangles must be positive/);
  reject(step+','+media+',rayMediumDepth:1,rayOverlap:true','true',/rayOverlap requires rayMediumDepth in 2\.\.8/);
});

test('07.03 the bilingual catalog describes closed-media scattering and its limits',()=>{
  const [entry]=catalog('cinema.rayScatterSteps');
  assert.equal(entry.id,'cinema.rayScatterSteps');
  for(const key of ['rayScatterSteps','scatter steps','single scattering','volume scattering','体积散射','镜中散射','散射步数'])
    assert.deepEqual(catalog(key),[entry]);
  assert.equal(entry.example,'acceptance/07/mirror-scatter.wl');
  assert.deepEqual(diagnose(entry.use+VIEW),[]);
  assert.ok(catalog('cinema')[0].exports.some(e=>e.signature===entry.use));
  const {type,default:def,minimum,maximum,help}=entry.fields.rayScatterSteps;
  assert.deepEqual([type,def,minimum,maximum],['i32','omitted',1,32]);
  assert.match(entry.description,/single scattering.*boundary:true.*rayMediumDepth in 1\.\.8.*单次体积散射/);
  for(const term of ['midpoints','Medium.scattering','Medium.phase','sunlight','local lights','rayOriginSolids','rayOverlap','extinction only','Sheets','Multiple scattering'])
    assert.ok(help.includes(term),term);
  assert.match(catalog('rayMediumDepth')[0].fields.rayMediumDepth.help,/rayScatterSteps/);
  assert.match(catalog('Medium')[0].description,/rayScatterSteps/);
});

test('07.03 portable builds preserve explicit scattering steps and leave old programs unset',()=>{
  const scene=opts=>`use s from "std/stock"
cinema {reflection:1.0,${opts}}
material Dye medium two_sided {
  surface(f){return Medium{normal:f.normal,boundary:true,ior:1.3,scattering:vec3(0.04,0.1,0.2),phase:0.35}}
}
material Mirror {surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}}
world {
  place s.Panel with Mirror at Transform{}
  place s.Block with Dye at Transform{scale:vec3(3.0)}
}`;
  for(const release of [false,true])for(const count of [undefined,1,32]){
    const opts=solids+',rayOriginSolids:1'+(count===undefined?'':',rayScatterSteps:'+count);
    const c=build(scene(opts),{portable:true,release,opt:release});
    const [section]=WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.meta');
    const meta=JSON.parse(new TextDecoder().decode(section));
    assert.deepEqual(meta.cinema,c.meta.cinema);
    assert.equal(meta.cinema.rayMediumDepth,2);
    assert.equal(meta.cinema.rayOriginSolids,1);
    assert.equal(Object.hasOwn(meta.cinema,'rayScatterSteps'),count!==undefined);
    assert.equal(meta.cinema.rayScatterSteps,count);
  }
});
