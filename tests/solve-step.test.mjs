// node --test tests/solve-step.test.mjs
// Exercise the public WL interface in Wasm, independently of equation lowering.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

const source=build(`
use solve from "std/solve"
input point:vec2=vec2(0.0)
input value:vec2=vec2(0.0)
input dx:vec2=vec2(1.0,0.0)
input dy:vec2=vec2(0.0,1.0)
input tolerance:f32=0.0
input iteration:i32=0
input special:i32=0
output scalar:vec3=vec3(0.0)
output vector:vec2=vec2(0.0)
output residual:vec2=vec2(0.0)
output determinant:f32=0.0
output first:i32=0
output second:i32=0
output count:i32=0
on tick(_dt){
  var f=value
  if special!=0{f.x=from_bits(special)}
  let a=solve.step1(point.x,solve.Jet1{value:f.x,dx:dx.x},tolerance,iteration)
  let b=solve.step2(point,solve.Jet2{value:f,dx:dx,dy:dy},tolerance,iteration)
  scalar=vec3(a.point,a.residual,a.det)
  vector=b.point
  residual=b.residual
  determinant=b.det
  first=a.status
  second=b.status
  count=if a.iterations==b.iterations{b.iterations}else{-99}
}
`,{release:true,portable:true});
const SOLVED=0,CONTINUE=1,SINGULAR=2,INVALID=3,STALLED=5;
const max=Math.fround(3.4028234663852886e38);
function fixture(){
  const p=instantiate(source);
  p.init();
  const {api}=ports(p);
  return (overrides={})=>{
    const inputs={point:[0,0],value:[0,0],dx:[1,0],dy:[0,1],tolerance:0,iteration:7,special:0,...overrides};
    api.write(inputs);
    p.tick();
    const r=api.read();
    assert.equal(r.count,inputs.iteration);
    if(r.first!==CONTINUE)assert.equal(r.scalar[0],inputs.point[0]);
    if(r.second!==CONTINUE)assert.deepEqual(r.vector,inputs.point);
    if(!inputs.special)assert.deepEqual(r.residual,inputs.value);
    return r;
  };
}

test('derivatives are columns and only the candidate moves on CONTINUE',()=>{
  assert.deepEqual(source.diags.list,[]);
  const step=fixture();
  const r=step({point:[7,-1],value:[8,1],dx:[2,3],dy:[-1,4]});
  assert.deepEqual(r.scalar,[3,8,2]);
  assert.deepEqual(r.vector,[4,1]);
  assert.equal(r.determinant,11);
  assert.deepEqual([r.first,r.second],[CONTINUE,CONTINUE]);
  const swap=step({point:[2,-1],value:[-6,2],dx:[0,2],dy:[3,0]});
  assert.deepEqual(swap.vector,[1,1]);
  assert.deepEqual([swap.first,swap.second,swap.determinant],[SINGULAR,CONTINUE,-6]);
});

test('residual and displacement must both fit, including both vector coordinates',()=>{
  const step=fixture();
  for(const [v,d,t,expected] of [[0,1,0,SOLVED],[.125,1,.125,SOLVED],
    [.125,.25,.125,CONTINUE],[.5,8,.125,CONTINUE]]){
    const r=step({point:[3,3],value:[v,v],dx:[d,0],dy:[0,d],tolerance:t});
    assert.deepEqual([r.first,r.second],[expected,expected]);
  }
  const y=step({point:[1,1],value:[0,.125],dy:[0,.25],tolerance:.125});
  assert.deepEqual([y.first,y.second],[SOLVED,CONTINUE]);
  assert.deepEqual(y.vector,[1,.5]);
  const stopped=step({point:[2**28,2**28],value:[1,1]});
  assert.deepEqual([stopped.first,stopped.second],[STALLED,STALLED]);
});

test('singular and ill-conditioned jets never certify exact zero residual',()=>{
  const step=fixture();
  const zero=step({dx:[0,0],dy:[0,0]});
  assert.deepEqual([zero.first,zero.second],[SINGULAR,SINGULAR]);
  const near=step({dx:[1,1],dy:[1,1+2**-20]});
  assert.deepEqual([near.second,near.determinant],[SINGULAR,2**-20]);
  assert.equal(step({dy:[0,2**-22]}).second,SINGULAR);
  assert.equal(step({dx:[1,2],dy:[2,4],value:[1,2]}).second,SINGULAR);
});

test('power-of-two scaling preserves the physical determinant and avoids intermediate overflow',()=>{
  const step=fixture();
  for(const e of [-63,-40,0,40,63]){
    const s=2**e;
    const r=step({dx:[s,0],dy:[0,s],value:[s,-2*s]});
    assert.deepEqual([r.first,r.second],[CONTINUE,CONTINUE]);
    assert.deepEqual(r.vector,[-1,2]);
    assert.equal(r.determinant,s*s);
  }
  const d=2**66;
  const r=step({dx:[d,d],dy:[d,d*(1+2**-8)],value:[d,d]});
  assert.deepEqual(r.vector,[-1,0]);
  assert.equal(r.determinant,2**124);
  assert.equal(step({dx:[max,0],dy:[0,max]}).second,INVALID);
  assert.equal(step({dx:[2**-80,0],dy:[0,2**-80]}).second,INVALID);
});

test('invalid data, overflow and subnormal inputs are distinct from success',()=>{
  const step=fixture();
  for(const options of [{special:0x7f800000},{special:0x7fc00000},{special:1},
    {iteration:-1},{tolerance:-.5},{point:[max,0],value:[-max,0]}]){
    const r=step(options);
    assert.deepEqual([r.first,r.second],[INVALID,INVALID]);
  }
});
