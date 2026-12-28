import assert from 'node:assert/strict';
import test from 'node:test';
import {build,diagnose,VIEW} from './util.mjs';

for(const kind of ['Surface','Medium']){
  const medium=kind==='Medium',key=medium?'coverage':'opacity';
  const scene=body=>`use s from "std/stock"
cinema {rayMaterials:true,reflection:1.0,reflectionLayers:2,rayMedia:true}
const QUARTER:f32=0.25
material Film ${medium?'medium':'two_sided'} {
  surface(f){${body}}
}
world {place s.Panel with Film at Transform{}}`;
  const values='normal:f.normal,'+(medium?'ior:1.52,rough:0.0':'albedo:vec3(0.7)');
  const init=e=>`return ${kind}{${values},${key}:${e}}`;
  const set=(e,op='=')=>`var m=${kind}{${values}}
    m.${key}${op}${e}
    return m`;
  test('07.03 '+kind+' distinguishes constant full coverage from partial or dynamic writes',()=>{
    const code=build(scene(init('1.0'))).meta.rayShader;
    for(const e of ['QUARTER*4.0','0.5+0.5','f32(4-3)','1.0-0.0']){
      assert.equal(build(scene(init(e))).meta.rayShader,code);
      const result=build(scene(set(e)));
      assert.ok(result.meta.rayShader);
      if(medium)assert.ok(result.meta.rayMedia);
    }
    for(const body of [init('0.99999'),init('QUARTER+0.5'),init('f.tint.w'),set('f.tint.w'),set('1.0','+='),set('0.0','*='),set('1.0-QUARTER')]){
      const shader=build(scene(body)).meta.rayShader;
      assert.match(shader,/fn rayCutout/,body);
      if(medium)assert.match(shader,/if\(!rayAccept\(m.coverage\)\)/,body);
      const negative=scene(body).replace(',reflectionLayers:2,rayMedia:true','');
      const errors=diagnose(negative+VIEW).filter(d=>d.severity==='error');
      assert.deepEqual(errors.map(e=>e.code),['E0266'],body);
    }
  });
}
