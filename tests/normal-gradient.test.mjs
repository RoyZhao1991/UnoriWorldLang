import assert from 'node:assert/strict';
import test from 'node:test';
import {resolve} from 'node:path';
import {check} from '../src/check.mjs';
import {Diags} from '../src/diag.mjs';
import {normalGradient} from '../src/normal-gradient.mjs';
import {ROOT,mem,overlay,VIEW} from './util.mjs';

// Supply the same two narrow code generation slots as the shader builder.
// An accidental call to ex() for a local, field or helper is a test failure.
const slots={
  ex(e){
    if(e.ref?.k==='uniform')return 'U['+e.ref.slot+']'+['','.x','.xy','.xyz',''][e.ty.words];
    if(e.k==='bool')return String(e.v);
    assert.equal(e.k,'float');
    return e.v+'f';
  },
  ty:t=>t.k==='vec'?t.name+'f':t.name
};
function gradient(entry,material,files={}){
  const d=new Diags(),prog=check(entry,overlay(files),d);
  assert.deepEqual(d.json(),[]);
  const fn=prog.batches.find(b=>b.mat.name===material).mat.fns.surface;
  return normalGradient(fn,slots,'testSlope');
}
function surface(body,extra=''){
  const source=`use s from "std/stock"
${extra}
material Water medium two_sided {surface(f){${body}}}
world {place s.Block with Water at Transform{}}
`+VIEW;
  return gradient(mem,'Water',{[mem]:source});
}
const medium=(normal,ior='1.5',boundary='true')=>
  'return Medium{normal:'+normal+',ior:'+ior+',boundary:'+boundary+',rough:0.0,caustics:0.7}';

test('07.03 checked lens and time-dependent wave closures lower to two directional columns',()=>{
  const lens=gradient(resolve(ROOT,'acceptance/07/mirror-focus.wl'),'Lens');
  const wave=gradient(resolve(ROOT,'examples/focusing/main.wl'),'Glass');
  for(const code of [lens,wave]){
    assert.match(code,/fn testSlope\(point:vec3f,face:vec3f,tint:vec4f,dx:vec3f,dy:vec3f\)->NormalGradient/);
    assert.match(code,/if\(ng\d+\)\{/);
    assert.match(code,/inverseSqrt\(/);
    assert.match(code,/safe_normalize3\(/);
    assert.match(code,/return NormalGradient\(ng\d+, ng\d+, ng\d+\)/);
    assert.doesNotMatch(code,/undefined|NaN|v_f\.|null/);
  }
  assert.match(lens,/tint\.x/);
  assert.match(wave,/U\[\d+\]\.xyz\.y/);
  assert.match(wave,/-sin\(/);
  assert.match(wave,/cos\(/);
});

test('07.03 product and constructor rules preserve both axes and constant components',()=>{
  const code=surface(medium('vec3(f.world.x*f.world.y,f.tint.z,f.normal.z)','f.tint.w'));
  for(const axis of ['dx','dy']){
    assert.ok(code.includes(axis+'.x * point.y + point.x * '+axis+'.y'));
  }
  assert.equal(code.match(/vec3f\(ng\d+, f32\(0\.\), f32\(0\.\)\)/g).length,2);
  assert.match(surface(medium('f.normal')),/NormalGradient\(face, vec3f\(0\.\), vec3f\(0\.\)\)/);
});

test('07.03 local snapshots survive mutation and only constant control flow is admitted',()=>{
  const code=surface(`var n=f.normal
    let keep=n
    if f.tint.z>0.0 {n=normalize(f.world)} else {n=keep}
    let m=if f.tint.w>0.0 {n} else {keep}
    ${medium('m')}`);
  assert.match(code,/let ng\d+ = ng0;/);
  assert.match(code,/return NormalGradient\(\);/);
  assert.match(code,/else\{/);
  assert.match(code,/select\(vec3f\(0\.\), ng\d+, ng\d+\)/);
  const settings='uniform index:f32=1.5\nconst closed:bool=true';
  assert.ok(surface('let active=closed;'+medium('f.normal','index','active'),settings));
});

test('07.03 ambiguous or unsupported medium dependencies retain the general optical path',()=>{
  for(const body of [
    medium('f.view'),medium('vec3(f.uv,1.0)'),medium('f.local'),medium('f.attr.xyz'),
    medium('f.normal','1.3+f.world.x'),medium('f.normal','1.3+f.normal.x'),
    medium('f.normal','1.3+f.view.x'),medium('f.normal','1.5','f.tint.z>0.0'),
    medium('f.normal','1.5','false'),medium('abs(f.world)'),
    medium('if f.world.x>0.0 {f.normal} else {-f.normal}'),
    'var n=f.normal;if f.world.z>0.0 {n=f.world};'+medium('n'),
    'var i=1.5;if f.normal.z>0.0 {i=1.2};'+medium('f.normal','i'),
    'var m=Medium{normal:f.normal,boundary:true};m.normal=f.world;return m',
    'if f.tint.x>0.0 {'+medium('f.normal')+'};'+medium('f.world')
  ])assert.equal(surface(body),null,body);
});

test('07.03 singular normal and nonsmooth subexpressions cannot supply unchecked columns',()=>{
  const code=surface(medium('normalize(f.world-f.world)'));
  const guard=code.indexOf('> 1e-30)){return NormalGradient();}');
  assert.ok(guard>=0&&guard<code.indexOf('inverseSqrt('));
  assert.equal(surface(medium('f.world/f.world.x')),null);
  assert.equal(surface(medium('slope(f.world)'),'fn slope(p:vec3)->vec3{return p}'),null);
  assert.equal(surface(medium('f.normal').replace('caustics:0.7','caustics:if f.world.x>0.0 {1.0} else {0.0}')),null);
  assert.equal(surface('var n=f.normal;n.x=f.world.x;'+medium('n')),null);
  assert.equal(surface('var i=1.5;if f.tint.x>0.0 {i=f.world.z};'+medium('f.normal','i')),null);
});
