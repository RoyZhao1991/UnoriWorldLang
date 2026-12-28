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
  assert.equal(surface(medium('slope(f.world)'),'fn slope(p:vec3)->vec3{return p}'),surface(medium('f.world')));
  assert.equal(surface(medium('f.normal').replace('caustics:0.7','caustics:if f.world.x>0.0 {1.0} else {0.0}')),null);
  assert.equal(surface('var n=f.normal;n.x=f.world.x;'+medium('n')),null);
  assert.equal(surface('var i=1.5;if f.tint.x>0.0 {i=f.world.z};'+medium('f.normal','i')),null);
});

test('07.03 calls preserve local identity, both columns and the original normal before reassignment',()=>{
  const module=`
fn echo(v:vec3)->vec3{return v}
fn spin(v:vec3,w:vec3)->vec3{
  let before=v
  var n=echo(v)
  if w.z>0.0 {n=cross(before,w)}
  return n
}
fn slope(g:Fragment)->vec3{
  let alias=g
  var n=alias.world
  let before=echo(n)
  n=spin(n,alias.normal)
  return normalize(before+spin(n,alias.normal))
}`;
  const code=surface(medium('slope(f)'),module);
  assert.match(code,/let ng\d+ = ng0;/);
  assert.equal(code.match(/cross\(/g).length,6);
  assert.match(code,/return NormalGradient\(ng\d+, ng\d+, ng\d+\);/);
  assert.doesNotMatch(code,/undefined|null|v_f\.|alias|echo|spin/);
  const simple='fn slope(p:vec3)->vec3{return p}';
  assert.equal(surface(medium('slope(slope(f.world))'),simple),surface(medium('f.world')));
});

test('07.03 a typed module can supply an entire medium and route a Fragment through nested calls',()=>{
  const material=`
fn warp(p:vec3)->vec3{return normalize(p)}
pub fn lens(g:Fragment,k:f32)->Medium{
  let n=warp(g.world-g.tint.xyz)
  ${medium('n','k')}
}`;
  const entry=`use s from "std/stock"
use glass from "./glass.wl"
material Water medium two_sided {surface(f){return glass.lens(f,f.tint.w)}}
world {place s.Block with Water at Transform{}}`+VIEW;
  const actual=gradient(mem,'Water',{[mem]:entry,'glass.wl':material});
  const inline=surface('let n=normalize(f.world-f.tint.xyz);'+medium('n','f.tint.w'));
  assert.ok(inline&&actual);
  assert.equal(actual,inline);
});

test('07.03 helper nesting cannot hide unsupported controls, normals or index dependencies',()=>{
  for(const [code,helpers] of [
    [medium('f.normal','idx(f.world)'), 'fn idx(p:vec3)->f32{return p.x+1.5}'],
    [medium('f.normal','idx(f.normal)'), 'fn idx(n:vec3)->f32{return if n.x>0.0 {1.3} else {1.4}}'],
    [medium('slope(f.world)'), 'fn slope(n:vec3)->vec3{return abs(n)}'],
    [medium('slope(f)'), 'fn slope(f:Fragment)->vec3{return f.view}'],
    [medium('slope(f.world)'), 'fn slope(p:vec3)->vec3{if p.x>0.0{return p};return -p}'],
    [medium('f.normal','1.5','closed(f.tint.x)'), 'fn closed(v:f32)->bool{return v>0.0}'],
    ['return lens(f)', 'fn lens(g:Fragment)->Medium{'+medium('g.normal','g.world.z')+'}'],
    ['return lens(f)', 'fn lens(g:Fragment)->Medium{'+medium('g.normal','g.normal.z')+'}']
  ])assert.equal(surface(code,helpers),null,helpers);
});

test('07.03 a large call graph falls back without expanding exponentially',()=>{
  const chain=(n,twice)=>Array.from({length:n},(_,i)=>{
    const prev=i?'level'+(i-1)+'(p)':'p';
    return 'fn level'+i+'(p:vec3)->vec3{return '+prev+(twice?'+'+prev:'')+'}';
  }).join('\n');
  assert.ok(surface(medium('level15(f.world)'),chain(16,false)));
  assert.equal(surface(medium('level16(f.world)'),chain(17,false)),null);
  assert.ok(surface(medium('level6(f.world)'),chain(7,true)));
  assert.equal(surface(medium('level7(f.world)'),chain(8,true)),null);
});
