import assert from 'node:assert/strict';
import test from 'node:test';
import {harness} from './compute-harness.mjs';
import {run} from './util.mjs';

const fields=`@range(-1.5,2.5,0.25) @keys("KeyD","KeyA") state voltage=-0.0
@range(-2147483648,2147483647,1) state counter=0
@choices("甲","乙","丙") state mode=1
input trim=-3 with {min:-7,max:2}
fn word(i:i32)->i32{
  if i==0{return bits(voltage.initial)}
  if i==1{return bits(-voltage.min)}
  if i==2{return counter.min}
  if i==3{return counter.max}
  if i==4{return -trim.min}
  if i==5{return trim.initial}
  if i==6{return mode.count}
  return bits(voltage.step)
}`;

test('the same declaration constants survive Wasm and WGSL with exact sign and integer endpoints',async t=>{
  const want=[-2147483648,0x3fc00000,-2147483648,2147483647,7,-3,3,0x3e800000];
  const cpu=fields+'\nstate a:[i32;8]=[0;8]\non tick(dt){for i in 0..8{a[i]=word(i)}}';
  const gpu=fields+'\nstorage a:[i32;8]\ncompute sampleWord(i) tick -> a {return word(i)}';
  for(const opt of [false,true])assert.deepEqual(run(cpu,1,{opt}).state('main.a'),want);
  const page=await harness(t);
  await page(gpu,async(p,read)=>{
    for(const key of ['KeyD','KeyA']){
      await p.key(key,true);await p.key(key,false);
      await p.ev('wl.step(1)');
      assert.deepEqual(await read('a'),want);
    }
  });
});
