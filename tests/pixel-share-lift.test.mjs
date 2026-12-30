import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {src,mem} from './util.mjs';

const scene=`use stock from "std/stock"
uniform unused:f32=1.0
uniform axis:vec2=vec2(1.0,0.0)
material A {surface(f){
  let q=axis.yx
  let signal=sin(cos(atan2(q.x,q.y)))
  return Surface{albedo:vec3(signal+f.uv.x),normal:f.normal}
}}
world{place stock.Panel with A at transform(vec3(0.0),NO_ROTATION,vec3(1.0))}
on view(a){axis=vec2(a,1.0-a);camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}`;
const tree='sin(cos(atan2(q.x,q.y)))';
const build=(text=scene,pixelLift=true,opts={})=>compile(mem,{...src(text),pixelLift,...opts});
function second(expression,stage=''){
  return scene.replace('world{',`material B {${stage} surface(f){
  return Surface{albedo:vec3(${expression}),normal:f.normal}
}}
world{place stock.Panel with B at transform(vec3(1.0),NO_ROTATION,vec3(1.0))
`);
}

test('a dynamic scalar tree is computed by the existing vertex entry and transported as one flat word',()=>{
  const ref=build(scene,false),c=build();
  assert.match(c.wgsl,/@location\(9\) @interpolate\(flat\) wl_flat: u32/);
  const {entry}=c.meta.materials.find(m=>m.name==='A');
  const vertex=c.wgsl.split('@vertex fn '+entry.vs+'(')[1].split('\n}')[0];
  assert.match(vertex,/o\.wl_flat=bitcast<u32>\(sin\(cos\(wl_angle_f32\(U\[1\]\.xy\.y, U\[1\]\.xy\.x\)\)\)\);/);
  assert.match(c.wgsl,/let v_signal: f32 = bitcast<f32>\(wl_flat\);/);
  assert.match(c.wgsl,/worldDx, worldDy\), o\.wl_flat\)/);
  assert.doesNotMatch(c.wgsl.split('@vertex fn '+entry.sh+'(')[1].split('\n}')[0],/wl_flat/);
  assert.doesNotMatch(ref.wgsl,/wl_flat/);
  assert.doesNotMatch(build(scene,true,{opt:false}).wgsl,/wl_flat/);
  assert.deepEqual(c.meta.rasterUniforms,[1]);
  for(const key of ['rasterUniforms','materials','motion','batches','meshes'])assert.deepEqual(c.meta[key],ref.meta[key]);
});

test('equivalent local spellings use the same flat result in either order',()=>{
  for(const prefix of ['let a=sin(cos(axis.x));let q=cos(axis.x)','let q=cos(axis.x);let b=sin(q);let a=sin(cos(axis.x))']){
    const text=scene.replace('let q=axis.yx','').replace('let signal='+tree,prefix)
      .replace('vec3(signal+f.uv.x)','vec3(a,sin(q),sin(q))');
    for(const pixelShare of [false,true]){
      const c=build(text,true,{pixelShare});
      assert.match(c.wgsl,/o\.wl_flat=bitcast<u32>\(sin\(cos\(/);
      assert.doesNotMatch(c.wgsl,/sin\(v_q\)/);
    }
  }
});

test('only an agreed expression is forwarded by a shared vertex program',()=>{
  const same=second('sin(cos(atan2(axis.y,axis.x)))');
  const c=build(same);
  assert.equal(c.wgsl.split('o.wl_flat=').length-1,1);
  assert.equal(c.wgsl.split('bitcast<f32>(wl_flat)').length-1,2);
  const conflict=second('sin(cos(atan2(axis.x,axis.y)))');
  assert.equal(build(conflict).wgsl,build(conflict,false).wgsl);
  const separate=second('sin(cos(axis.y))','varying(v){return vec4(v.uv,1.0,1.0)}');
  const split=build(separate);
  assert.equal(split.wgsl.split('o.wl_flat=').length-1,2);
  assert.match(split.wgsl,/@location\(5\) attr: vec4f/);
  assert.deepEqual(split.meta.materials,build(separate,false).meta.materials);
});

test('view bindings and repeated sites preserve dependency and call identity',()=>{
  const text=scene.replace('uniform axis:vec2=vec2(1.0,0.0)','input phase:f32=0.0\n@view uniform axis:vec2=vec2(phase,1.0)')
    .replace('axis=vec2(a,1.0-a);','').replace('signal+f.uv.x','signal+'+tree);
  for(const pixelShare of [false,true]){
    const c=build(text,true,{pixelShare});
    assert.equal(c.wgsl.split('o.wl_flat=').length-1,1);
    assert.equal(c.wgsl.split('bitcast<f32>(wl_flat)').length-1,2);
    assert.deepEqual(c.meta.rasterUniforms,[1]);
  }
});

test('retain the complete fragment program without a safe, worthwhile uniform tree',()=>{
  for(const text of [
    scene.replace('axis=vec2(a,1.0-a);',''),
    scene.replace('let q=axis.yx','let q=f.uv.yx'),
    scene.replace('let q=axis.yx','let q=axis.yx*f.uv'),
    scene.replace(tree,'sin(cos(q.x*q.y+q.x))'),
    scene.replace(tree,'atan2(q.x,q.y+0.0)'),
    scene.replace(tree,'sin(q.y)'),
    scene.replace(tree,'sin(log(q.x))'),
    scene.replace(tree,'sin(cos(q).x)'),
    scene.replace(tree,'if q.x>0.0 {'+tree+'} else {0.0}'),
    scene.replace('let q=axis.yx','var q=axis.yx;q=q.yx'),
    scene.replace('material A {','material A blend {'),
    scene.replace('material A {','material A display {'),
    scene.replace(tree,'wave(q.x)')+'\nfn wave(x:f32)->f32{return cos(sin(x))}'
  ])assert.equal(build(text).wgsl,build(text,false).wgsl,text);
});
