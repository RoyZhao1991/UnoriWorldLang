import test from 'node:test';
import assert from 'node:assert/strict';
import {run} from './util.mjs';
import {harness} from './compute-harness.mjs';

const functions=`use color from "std/color"
fn swatch(i:i32)->f32{
  let x=f32(i%256)/255.0
  let v=color.linear(vec3(0.0,x,1.0))
  if i<256{return v.y}
  if i<512{return color.srgb(v).y}
  if i<768{return color.srgb(vec3(x)).x}
  let c=color.rgba(#71a2f5,0.625)
  if i==768{return c.x}
  if i==769{return c.y}
  if i==770{return c.z}
  if i==771{return c.w}
  if i==772{return color.rgba(vec3(-1.0),2.0).w}
  if i==773{return color.rgba(vec3(2.0),-1.0).w}
  if i==774{return color.linear(vec3(2.0)).x}
  return color.srgb(vec3(-1.0)).x
}`;
const lut=f=>Array.from({length:256},(_,i)=>f(i/255));
const expected=[
  ...lut(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4),
  ...lut(x=>x),
  ...lut(x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055),
  113/255,162/255,245/255,.625,1,0,1,0
];
function check(values){
  assert.equal(values.length,expected.length);
  for(const [i,x] of expected.entries()){
    assert.ok(Math.abs(x-values[i])<2e-6,JSON.stringify({i,x,actual:values[i]}));
    assert.equal(Math.round(x*255),Math.round(values[i]*255));
  }
}
test('std/color quantizes all byte inputs correctly in CPU and WebGPU computations',async t=>{
  const cpu=functions+'\nstate a:[f32;776]=[0.0;776]\non tick(dt){for i in 0..776{a[i]=swatch(i)}}';
  for(const opt of [true,false])check(run(cpu,1,{opt}).state('main.a'));
  const page=await harness(t);
  await page(functions+'\nstorage a:[f32;776]\ncompute sample(i) tick -> a {return swatch(i)}',async (p,read)=>{
    await p.ev('wl.step(1)');
    check(await read('a'));
  });
});
