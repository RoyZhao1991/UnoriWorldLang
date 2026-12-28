import assert from 'node:assert/strict';
import test from 'node:test';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {mem,src} from '../util.mjs';
import {analyze,lift} from './lift.mjs';
import {constants,fold} from './constants.mjs';

// A different pure table, control layout, field values and loop size. No
// material, shader function, resolution or program name from the benchmark.
function sample({body='sum(knobs)',bound='5',out='grade{exposure:1.5,bloom:0.125}',
  camera='camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0)}'}={}){
  const code=`
universe {adaptive:false}
cinema {curve:"reinhard"}
uniform offset:vec4=vec4(0.25)
uniform knobs:vec4=vec4(0.5)
fn wave(k:i32,u:vec4)->vec4{return vec4(sin(f32(k)+u.y))}
fn sum(t:vec4)->vec3{
  var v=vec3(0.0)
  for n in 0..${bound}{
    let value=wave(n,t)
    v+=value.xyz
  }
  return v
}
sky(d){return ${body}+offset.xyz+d}
on view(a){
  knobs=vec4(a)
  ${camera}
  ${out}
}`;
  return compile(mem,{...src(code),portable:true});
}
test('lift eligibility requires an invariant uniform at every call and sufficient varying capacity',()=>{
  const c=sample(),p=analyze(c);
  assert.equal(p.size,5);assert.equal(p.slot,1);
  assert.ok(analyze(c,6));assert.equal(analyze(c,5),undefined);
  assert.equal(analyze(sample({body:'sum(vec4(d,1.0))'})),undefined);
  assert.equal(analyze(sample({body:'sum(knobs)+sum(offset)'})),undefined);
  assert.equal(analyze(sample({bound:'16'})),undefined);
  const source=Buffer.from(c.wasm);
  const variant=lift(c);
  assert.equal((variant.compiled.wgsl.match(/@interpolate\(flat\) wl_flat_/g)??[]).length,5);
  assert.ok(WebAssembly.validate(variant.compiled.wasm));
  assert.deepEqual(Buffer.from(c.wasm),source);
});
test('constant specialization includes compiler defaults and refuses varying or conditional state',()=>{
  const c=sample(),original=webPage(c),plan=constants(c);
  assert.deepEqual(plan.grade,[1.5,.125,.25,1]);
  assert.deepEqual(plan.tintAndFade,[1,1,1,0]);
  const optimized=fold(original,c);
  assert.notEqual(optimized.html,original);
  assert.equal(webPage(c),original);
  assert.match(optimized.wgsl,/0\.125f/);
  assert.doesNotMatch(optimized.wgsl,/F\[12\]\.y/);
  for(const out of ['grade{bloom:a}','if a>0.5{grade{exposure:2.0}}','']){
    const d=sample({out}),page=webPage(d);
    assert.equal(constants(d),undefined);
    assert.equal(fold(page,d).html,page);
  }
});
