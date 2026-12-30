import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from './util.mjs';

function source(expression,init='let i=i32(f.uv.x*299.0);let p=field[i];let q=p.yx',extra=''){
  return `use stock from "std/stock"
storage sensor:[vec2;299]
storage field:[vec4;299]
compute basis(i) frame -> field {
  let p=sensor[i]
  let a=atan2(p.y,p.x)
  return vec4(p,a,sin(a))
}
${extra}
material Probe {surface(f){
  ${init}
  return Surface{albedo:vec3(${expression}),normal:f.normal}
}}
world{place stock.Panel with Probe at transform(vec3(0.0),NO_ROTATION,vec3(4.0))}`;
}
const angle='atan2(p.y,p.x)',alias='atan2(q.x,q.y)';
const count=(c,s)=>c.wgsl.split(s).length-1;

test('a pixel can share a typed nested tree without trusting a compute result',()=>{
  const code=source('sin('+angle+'),sin('+alias+'),sin(p.z)');
  const c=build(code),ref=build(code,{pixelShare:false});
  assert.match(c.wgsl,/let wl_pixel_0: f32 = sin\(wl_angle_f32\(v_p\.y, v_p\.x\)\);/);
  assert.match(c.wgsl,/vec3f\(wl_pixel_0, wl_pixel_0, sin\(v_p\.z\)\)/);
  assert.equal(count(c,'let wl_pixel_'),1);
  assert.equal(count(ref,'wl_angle_f32(')-count(c,'wl_angle_f32('),1);
  assert.doesNotMatch(ref.wgsl,/wl_pixel_/);
  assert.doesNotMatch(build(code,{opt:false}).wgsl,/wl_pixel_/);
  assert.deepEqual(c.meta.compute,ref.meta.compute);
  assert.deepEqual(c.meta.cells,ref.meta.cells);
  assert.deepEqual(c.meta.frameRanges,ref.meta.frameRanges);
});

test('existing immutable declarations remain the first bindings of shared subtrees',()=>{
  const code=source('sin('+angle+'),cos('+alias+'),sin(a)',
    'let i=i32(f.uv.x*299.0);let p=field[i];let q=p.yx;let a='+angle);
  const c=build(code);
  assert.match(c.wgsl,/let v_a: f32 = wl_angle_f32\(v_p\.y, v_p\.x\);/);
  assert.match(c.wgsl,/let wl_pixel_\d+: f32 = sin\(v_a\);/);
  assert.match(c.wgsl,/vec3f\((wl_pixel_\d+), cos\(v_a\), \1\)/);
  assert.equal(count(c,'let wl_pixel_'),1);
});

test('storage binding and exact integer index identify each read',()=>{
  const code=source('sin(p.x),sin(field[i].x),sin(field[0].x)');
  const c=build(code);
  assert.match(c.wgsl,/vec3f\(wl_pixel_0, wl_pixel_0, sin\(wl_cell_\d+\[/);
  assert.match(build(source('sin(field[0].x),sin(field[0].x),sin(field[1].x)')).wgsl,/let wl_pixel_0/);
  const extra='storage other:[vec4;299]';
  const distinct=source('sin(p.x),sin(other[i].x),sin(field[i+1].x)',undefined,extra);
  assert.equal(build(distinct).wgsl,build(distinct,{pixelShare:false}).wgsl);
});

test('fragment and uniform sources are scoped to each invocation',()=>{
  const code=source('cos(sin(q.x)),cos(sin(f.uv.y)),sin(gain)+sin(gain)',
    'let q=f.uv.yx','uniform gain:f32=1.25');
  const c=build(code);
  assert.equal(count(c,'let wl_pixel_'),2);
  assert.match(c.wgsl,/let wl_pixel_\d+: f32 = cos\(sin\(v_q\.x\)\);/);
  assert.match(c.wgsl,/let wl_pixel_\d+: f32 = sin\(U\[/);
});

test('leave arithmetic, swapped operands, control flow and unknown calls unchanged',()=>{
  const cases=[
    source('sin(p.x*p.y+p.z)+sin(p.x*p.y+p.z)'),
    source('cos(r)+cos(r)','let p=field[0];let r=p.x*p.y+p.z'),
    source('sin(p.x),sin(-p.x),sin(p.x+0.0)'),
    source('atan2(p.y,p.x)+atan2(p.x,p.y)'),
    source('sin(p.x)+sin(p.z)'),
    source('sin(p.xy).x+sin(p.xy).x'),
    source('sin(p.x)+sin(p.x)','var p=field[0];p=p.yxwz'),
    source('if p.x>0.0 {log(p.x)+log(p.x)} else {0.0}'),
    source('wave(p.x)+wave(p.x)',undefined,'fn wave(x:f32)->f32{return sin(x)}'),
    source('sin(field[i+1].x)+sin(field[i+1].x)'),
    source('sin(f.uv.x)+sin(f.world.x)')
  ];
  for(const code of cases)assert.equal(build(code).wgsl,build(code,{pixelShare:false}).wgsl,code);
});
