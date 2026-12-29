import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from './util.mjs';

const imported=`
@option pub const ID:i32=1
pub struct Value { v:f32 }
const levels:[f32;3]=[1.0,2.0,3.0]
pub fn shade(x:f32)->Value{return Value{v:levels[ID]*x}}`;
const program=`
use a from "layer.wl" with {ID:1}
use b from "layer.wl" with {ID:2}
fn power(x:f32)->f32{
  let u=a.shade(x)
  let v=b.shade(x)
  return u.v+v.v
}
sky(d){return vec3(power(d.x))}
storage samples:[f32;128]
compute field(i) tick -> samples {return power(f32(i))}
`;
const files={'layer.wl':imported,'cpu.wl':'pub fn update(x:i32)->i32{return x+1}'};
test('CPU-only imports, functions and handlers leave WGSL names stable for both material and compute paths',()=>{
  const added=`use control from "cpu.wl"
state stepCount=0
fn update(){stepCount=control.update(stepCount)}
on tick(dt){update()}`;
  for(const opt of [true,false]){
    const a=build(program,{opt,stableShaderNames:true},files),b=build(added+program,{opt,stableShaderNames:true},files);
    assert.deepEqual(a.diags.json(),[]);
    assert.equal(a.wgsl,b.wgsl);
    const j=c=>c.meta.compute.jobs[0].code;
    assert.equal(j(a),j(b));
    for(const code of [a.wgsl,j(a)]){
      assert.equal(new Set(code.match(/\bf_\d+_shade\b/g)).size,2);
      assert.equal(new Set(code.match(/\bS_\d+_Value\b/g)).size,2);
      assert.equal(new Set(code.match(/\bc_\d+_levels\b/g)).size,2);
    }
    assert.notEqual(Buffer.compare(Buffer.from(a.wasm),Buffer.from(b.wasm)),0);
  }
});

test('a real shader dependency edit still changes the output, even when its type stays the same',()=>{
  const a=build(program,{stableShaderNames:true},files),b=build(program,{stableShaderNames:true}, {...files,'layer.wl':imported.replace('3.0','4.0')});
  assert.notEqual(a.wgsl,b.wgsl);
  assert.notEqual(a.meta.compute.jobs[0].code,b.meta.compute.jobs[0].code);
});
