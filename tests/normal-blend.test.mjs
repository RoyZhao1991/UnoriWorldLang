import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from './util.mjs';

// Exercise type checking, closure analysis and WGSL lowering together.
function compile(expression,helpers='',before='',index='1.5'){
  const c=build(`use s from "std/stock"
cinema {reflection:"scene",rayTriangles:16,reflectionLayers:2,rayMediumDepth:1,raySunPaths:9}
${helpers}
material Pane medium two_sided {
  surface(f){
    ${before}
    return Medium{normal:${expression},ior:${index},boundary:true,rough:0.0,caustics:1.0}
  }
}
material Screen {surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz}}}
world {
  place s.Block with Pane at Transform{}
  place s.Panel with Screen at Transform{}
}`);
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(WebAssembly.validate(c.wasm));
  return {...c.report.rayPlan,shader:c.meta.rayShader};
}

test('07.03 blend of moving normals includes both endpoint derivatives and the scalar profile derivative',()=>{
  const {shader,features}=compile('normalize(mix(f.world,f.world.zyx,profile(lo,hi,f.world.y)))',
    `const hi:f32=0.25
fn profile(a:f32,b:f32,x:f32)->f32{return smoothstep(a,b,x)}`,'let lo=-0.25');
  assert.equal(features.solarDifferentials,true);
  assert.equal(features.solarSearch,'guided');
  assert.equal(features.solarHelperCalls,1);
  assert.match(shader,/clamp\(\(point\.y - ng\d+\) \/ ng\d+, f32\(0\.\), 1\.\)/);
  assert.match(shader,/6\. \* (ng\d+) \* \(1\. - \1\) \/ ng\d+/);
  for(const d of ['dx','dy']){
    assert.ok(shader.includes(' * '+d+'.y;'));
    assert.ok(shader.includes('mix('+d+', '+d+'.zyx, '));
  }
  assert.equal(shader.match(/\+ \(point\.zyx - point\) \* ng\d+/g).length,2);
});

test('07.03 vectors use splatted edges and a derivative per component',()=>{
  for(const n of [2,3,4]){
    const p=['','','f.world.xy','f.world','vec4(f.world,0.5)'][n];
    const mix='mix('+p+',vec'+n+'(0.75),smoothstep(0.0,1.0,'+p+'))';
    const normal=n===2?'vec3('+mix+',1.0)':n===3?mix:mix+'.xyz';
    const {shader,features}=compile(normal);
    assert.ok(features.solarDifferentials);
    const v='vec'+n+'f';
    assert.ok(shader.includes('smoothstep('+v+'(0.0f), '+v+'(1.0f), '));
    assert.ok(shader.includes(', '+v+'(0.), '+v+'(1.))'));
    assert.ok(shader.includes(', '+v+'(0.), ng'));
    assert.doesNotMatch(shader,/undefined|NaN/);
  }
});

test('07.03 scalar mix with fixed endpoints can drive spatial slopes but cannot hide a varying index',()=>{
  const expr='mix(1.25,1.5,smoothstep(0.0,1.0,f.world.x))';
  const {features,shader}=compile('vec3('+expr+',0.0,1.0)');
  assert.equal(features.solarSearch,'guided');
  assert.equal(shader.match(/\(1\.5f - 1\.25f\) \* ng\d+/g).length,2);
  const flat=compile('mix(f.normal,f.tint.xyz,smoothstep(0.0,1.0,f.tint.w))');
  assert.ok(flat.features.solarDifferentials);
  assert.equal(flat.features.solarSearch,undefined);
  assert.equal(compile('f.normal','','',expr).solarFallbacks[0].reason,'varying-index');
});

test('07.03 unproved, reversed, equal and binary32-collapsed ramps retain the general solver',()=>{
  for(const [edges,before] of [
    ['f.tint.x,1.0'],['f.world.x,1.0'],['1.0,0.0'],['0.0,0.0'],['1.0,1.00000001'],
    ['-1.0e-38,1.0e-38'],['lo,1.0','var lo=0.0;lo=f.tint.x']
  ]){
    const {features,solarFallbacks}=compile('smoothstep('+edges+',f.world)','',before);
    assert.equal(features.solarDifferentials,undefined);
    assert.equal(features.solarSearch,undefined);
    assert.equal(solarFallbacks[0].reason,'unproved-smoothstep-range');
  }
});
