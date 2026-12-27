import assert from 'node:assert/strict';
import test from 'node:test';
import {diagnose,build,VIEW} from './util.mjs';

const base=`use s from "std/stock"
cinema {rayMaterials:true,rayMedia:true,rayMediumDepth:2,rayScatterSteps:8,reflectionLayers:4}
fn bath(f:Fragment)->Medium {
  var m=Medium{normal:f.normal,boundary:true,rough:0.0,phase:0.3}
  m.scattering.x=f.tint.x
  return m
}
material Glass medium two_sided {surface(f){return bath(f)}}
world {place s.Block with Glass at Transform{}}`;
const warnings=source=>diagnose(source+VIEW).map(d=>{
  assert.equal(d.code,'W0307');
  assert.equal(d.severity,'warning');
  const field=source.split('\n')[d.line-1].slice(d.col-1,d.endCol-1);
  assert.ok(d.message.includes('Medium.'+field));
  return field;
}).sort();
test('07.03 single scattering follows reachable field assignments and respects sheet diagnostics',()=>{
  assert.deepEqual(warnings(base),[]);
  assert.deepEqual(warnings(base.replace('rayScatterSteps:8,','')),['phase','scattering']);
  const thin=base.replace('boundary:true','boundary:false');
  assert.deepEqual(warnings(thin),['phase','scattering']);
  assert.deepEqual(warnings(base.replace('world {',`material Thin medium {
    surface(f){return Medium{normal:f.normal,rough:0.0,scattering:f.tint.xyz,phase:0.2}}
  }
  world {place s.Panel with Thin at Transform{}
  `)),['phase','scattering']);
  assert.deepEqual(warnings(base.replace('phase:0.3','phase:0.3,foam:0.2')),['foam']);
});
test('07.03 compile out zero and unreachable scattering without changing the old ray program',()=>{
  for(const release of [false,true]){
    const shader=code=>build(code,{release,portable:true}).meta.rayShader;
    for(const inactive of [base.replace('boundary:true','boundary:false'),
      base.replace('m.scattering.x=f.tint.x','m.scattering.x=0.0'),
      base.replace('m.scattering.x=f.tint.x','let clear=vec3(0.0);m.scattering=clear'),
      base.replace('m.scattering.x=f.tint.x','')]){
      assert.equal(shader(inactive),shader(inactive.replace('rayScatterSteps:8,','')));
    }
    const active=shader(base);
    assert.match(active,/fn rayScatter\(/);
    assert.match(active,/select\(current\/nextIndex,1\.,current==nextIndex\)/);
    assert.doesNotMatch(active,/extra\.items|cone_gain\(/);
    assert.match(shader(base.replace('boundary:true','boundary:f.tint.y>0.0')),/fn rayScatter\(/);
  }
});
