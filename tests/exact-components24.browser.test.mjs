import {strict as assert} from 'node:assert';
import test from 'node:test';
import {harness} from './compute-harness.mjs';
import {run} from './util.mjs';

const source=`const modes:[f32]=["north":1.0,"east":2.0,"south":4.0,"west":8.0]
fn sampleValue(i:i32)->f32{
  let x=if i%2==0 {4096} else {-4096}
  let m=if i%4<2 {0} else {2}
  let n=if x>0 {0} else {1}
  let value:vec4=(x*x,-x*4096,m+n,if i%4==0 {x} else {1-x})
  if i<4 {return value.x}
  if i<8 {return value.y}
  if i<12 {return value.z}
  if i<16 {return value.w}
  return modes[m+n]
}`;

test('the same range proof supports vector components and shader indices on WebGPU',async t=>{
  const expected=[16777216,16777216,16777216,16777216,
    -16777216,16777216,-16777216,16777216,0,1,2,3,
    4096,4097,-4095,4097,1,2,4,8];
  const cpu=source+'\nstate a:[f32;20]=[0.0;20]\non tick(dt){for i in 0..20{a[i]=sampleValue(i)}}';
  for(const opt of [true,false])assert.deepEqual(run(cpu,1,{opt}).state('main.a'),expected);
  const page=await harness(t);
  await page(source+'\nstorage a:[f32;20]\ncompute sample(i) tick -> a {return sampleValue(i)}',
    async(p,read)=>{
      await p.ev('wl.step(1)');
      assert.deepEqual(await read('a'),expected);
    });
});
