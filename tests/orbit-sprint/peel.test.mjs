import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT,mem,src} from '../util.mjs';
import {compile} from '../../src/compile.mjs';
import {emitWgsl} from '../../src/wgsl.mjs';
import {peel} from './peel.mjs';

const simple=`
program "indexed light" {tick_rate:60hz}
uniform magnitude:f32=0.75
fn tone(scale:f32,k:i32)->vec3{
  if k==2{return vec3(0.5)}
  return vec3(scale*0.05*f32(k))
}
sky(d){
  var light=vec3(0.0)
  for j in 2..19{
    let color=tone(magnitude,j)
    light+=color
  }
  return light
}
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}
`;
test('peel one boundary predicate without changing the old checked tree',()=>{
  for(const [c,axis,split] of [
    [compile(join(ROOT,'examples/equation-orbit/main.wl')),0,[0,1,13]],
    [compile(mem,src(simple)),1,[2,3,19]]]){
    const {compiled,plan}=peel(c);
    assert.deepEqual(plan.split,split);
    assert.equal(plan.axis,axis);
    assert.notEqual(compiled.wgsl,c.wgsl);
    assert.equal(emitWgsl(c.prog,c.diags).code,c.wgsl);
    assert.deepEqual(compiled.meta,c.meta);
    assert.deepEqual(compiled.report,c.report);
    assert.deepEqual(c.diags.json(),[]);
  }
});
test('reject unrelated index, interior split, breaks, short loops or other conditions',()=>{
  for(const [from,to] of [
    ['magnitude,j','magnitude,j+1'],['k==2','k==3'],['k==2','k<=2'],['2..19','2..4'],
    ['light+=color','if j==2 {break}\n    light+=color']
  ]){
    const c=compile(mem,src(simple.replace(from,to)));
    assert.equal(peel(c).compiled,c);
  }
});
