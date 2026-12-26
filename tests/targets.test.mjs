import test from 'node:test';
import assert from 'node:assert/strict';
import {ports} from '../runtime/ports.js';
import {instantiate} from '../wl.mjs';
import {build,VIEW,diagnose} from './util.mjs';
import {webPage} from '../src/web.mjs';

test('typed host batches are atomic, outputs are copied and tracks follow simulation time',()=>{
  const p=instantiate(build(`
input phase:f32=0.0
input cursor:vec2=vec2(0.0)
input gate:bool=false
input count:i32=1
output result:vec2=vec2(0.0)
output level:f32=0.0
output live:bool=false
timeline envelope: 1s {
  track mixIn:f32 smooth {
    0s => 0.0
    1s => 1.0
  }
}
on tick(_dt) {
 result=cursor*f32(count)
 live=gate
 level=envelope.mixIn(phase)
}`));
  p.init();
  const {api,advance}=ports(p);
  api.write({cursor:[0.5,1],count:2,gate:true});
  for(const bad of [{cursor:[0]},{gate:1},{count:3.2},{cursor:[NaN,0]},{phase:1e45},{result:[0,0]},{missing:1}])
    assert.throws(()=>api.write({count:7,...bad}));
  p.tick();
  assert.deepEqual(api.read(),{result:[1,2],level:0,live:true});
  api.read().result[0]=100;
  assert.deepEqual(api.read('result').result,[1,2]);
  assert.throws(()=>api.read('cursor'));
  assert.throws(()=>api.track('gate'));
  const host=api.track('phase',{limit:3});
  host.append([[0,0],[1,1]]);
  assert.throws(()=>host.append([[2,2],[1,3]]));
  assert.equal(host.length,2);
  advance(.25);p.tick();assert.equal(api.read().level,.15625);
  host.pause();advance(32);p.tick();assert.equal(host.time,.25);
  host.seek(.5);p.tick();assert.equal(api.read().level,.5);
  host.resume();advance(.5);p.tick();assert.equal(api.read().level,1);
  host.append([[2,.75],[3,0]]);
  assert.equal(host.length,3);
  host.seek(2);p.tick();assert.equal(api.read().level,.84375);
  assert.throws(()=>api.write({phase:1}));
  host.clear();p.tick();assert.equal(api.read().level,0);
  host.append([[0,.5]]);host.close();
  assert.throws(()=>host.resume());
  api.write({phase:0});
  const xy=api.track('cursor',{mode:'smooth'});
  xy.append([[0,[0,0]],[1,[1,2]]]);
  xy.seek(.25);p.tick();assert.deepEqual(api.read().result,[.3125,.625]);
  const flag=api.track('gate',{mode:'step'});
  flag.append([[0,false],[1,true]]);advance(.5);p.tick();assert.equal(api.read().live,false);
  advance(.5);p.tick();assert.equal(api.read().live,true);
});

test('reject invalid image, port, paint and stage use before generating shaders',()=>{
  for(const code of [
    'texture X[0,32]', 'texture X[8192,16]', 'texture X[4,4] linear {}',
    'texture X[4,4] { camera{eye:vec3(2.0),look:vec3(0.0)} }',
    'texture X[4,4] { let q=sample2d(X,vec2(0.0)) }',
    'texture X[4,4]\non tick(_d){let a=sample2d(X,vec2(0.0))}',
    'input number:i32=0\non tick(_d){number=2}',
    'state a:i32=0\ntexture X[1,1]{a=1}',
    'output a:[i32;2]=[0,1]',
    'material Foo { varying(v){return v.uv} surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}} }',
    'material Foo {surface(f){return Surface{albedo:sample2d(Nope,f.uv).xyz,normal:f.normal}}}',
    'program "bad" {transparent:true}\nsky(d){return d}'
  ])assert.ok(diagnose(code+VIEW).some(x=>x.severity==='error'),code);
});

test('web output omits unused target modules, pure vector stays GPU free',()=>{
  const vector=webPage(build(''));
  assert.doesNotMatch(vector,/function textureBank|function ports|requestAdapter/);
  const direct=build(`use s from "std/stock"
material Color display {surface(f){return Surface{normal:f.normal,albedo:vec3(0.5)}}}
world {place s.Panel with Color at translate(vec3(0.0))}`);
  assert.equal(direct.meta.output,'direct');
  assert.doesNotMatch(webPage(direct),/fn grade_fs|function textureBank/);
});
