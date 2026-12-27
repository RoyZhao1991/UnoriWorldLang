import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';

test('01.04 conditional one-slice transfer, deterministic playback and release',async t=>{
  const check=await harness(t);
  await check(4,async p=>{
    const initial=await p.ev('wl.world.compute.stats.uploaded');
    await p.ev('wl.step(3)');
    assert.deepEqual(await p.ev('wl.io.read().pair'),[3,9]);
    assert.deepEqual(await p.ev('[wl.world.compute.stats.uploaded,wl.world.compute.stats.downloaded]'),[initial+12,24]);
    await p.ev('wl.io.write({active:false,address:65536});wl.step(2)');
    assert.deepEqual(await p.ev('wl.io.read().pair'),[3,9]);
    assert.equal(await p.ev('wl.world.compute.stats.downloaded'),24);
    await p.ev('wl.io.write({active:true});wl.step(1)');
    assert.deepEqual(await p.ev('wl.io.read().pair'),[3,65540]);
    await p.ev('wl.world.snapshot().then(s=>{window.saved=s})');
    await p.ev('wl.step(6)');
    const after=await p.ev('[wl.hash(),wl.io.read().pair]');
    await p.ev('wl.world.restore(saved);wl.step(6)');
    assert.deepEqual(await p.ev('[wl.hash(),wl.io.read().pair]'),after);
  });
  await check(4,async p=>{
    assert.ok(await p.until('wl.io.read().pair[0]>2'));
    assert.equal(await p.ev('wl.io.read().pair[1]-wl.io.read().pair[0]'),6);
  },true);
});

test('CPU observes complete slices at startup and a consistent previous result in each tick',async t=>{
  await (await harness(t))(`
    storage ids:[i32;20]
    storage vs:[vec4;20]
    state q:[i32;3]=[0;3]
    output sum:i32=0
    output v:vec4=vec4(0.0)
    compute seed(i) start -> ids {return i*2}
    compute advance(i) tick -> ids {return ids[i]+1}
    compute high(i) tick -> vs {return vec4(f32(i),2.0,-4.0,1.0)}
    readback start -> q = ids[4]
    readback tick -> q = ids[4]
    readback tick -> v = vs[19]
    on tick(dt){sum+=q[0]+q[1]+q[2]}`,async p=>{
    await p.ev('wl.step(4)');
    assert.deepEqual(await p.ev('wl.io.read()'),{sum:138,v:[19,2,-4,1]});
    assert.equal(await p.ev('wl.world.compute.stats.downloaded'),124);
  });
});
async function key(p,k){
  await p.key(k,true);await p.key(k,false);
  await p.ev('wl.step(1)');
}
test('01.08 an authored checkpoint restores CPU readback, all GPU cells and dirty mirrors',async t=>{
  await (await harness(t))(8,async (p,read)=>{
    await p.ev('wl.step(2)');await key(p,'KeyS');
    const saved=await p.ev('wl.io.read()');
    assert.equal(saved.steps,3);
    await p.ev('wl.step(1)');
    const expected=await read('cells');
    await p.ev('wl.world.cloud.snapshot().then(s=>{window.cloudA=s;})');
    await key(p,'KeyR');assert.deepEqual(await p.ev('wl.io.read()'),saved);
    await p.ev('wl.step(1)');
    assert.deepEqual(await read('cells'),expected);
    assert.deepEqual(await read('tickNumber'),[4]);
    assert.ok(await p.ev(`wl.world.cloud.snapshot().then(s=>{
      const a=new Uint32Array(cloudA.particles),b=new Uint32Array(s.particles);
      return a.length>0 && s.steps===cloudA.steps && s.steps===4 && a.every((v,i)=>v===b[i]);
    })`));
    for(let i=0;i<expected.length;i++)assert.equal(expected[i],(i+65532)%65536+16);
    await p.ev('wl.step(8)');await key(p,'KeyR');
    assert.deepEqual(await p.ev('wl.io.read()'),saved);
  });
});
test('10.01 observed telemetry reaches a release program with units and missing data markers',async t=>{
  await (await harness(t))('10.01',async p=>{
    assert.ok(await p.until('wl.io.read().memory[3]>0 && wl.io.read().times[0]>0'));
    const {times,memory,stages}=await p.ev('wl.io.read()');
    assert.ok(times[0]>0&&times[1]>=0&&(times[2]===-1||times[2]>=0)&&times[3]===0);
    assert.ok(memory[0]>0&&memory[2]>memory[3]);
    assert.equal(memory[3],.25);
    assert.ok(stages[3]>0);
  },true);
});
test('10.04 keyboard checkpoint with 131072 particles, histories and GPU attributes',async t=>{
  await (await harness(t))('10.04',async p=>{
    await p.ev('wl.step(2)');await key(p,'KeyS');
    assert.equal(await p.ev('wl.io.read().steps'),3);
    await key(p,'Space');await p.ev('wl.step(5)');
    assert.equal(await p.ev('wl.io.read().steps'),3);
    await key(p,'Space');await p.ev('wl.step(3)');
    await p.ev('wl.world.snapshot().then(s=>{window.expected=s;})');
    const a=await p.pixels();
    await key(p,'KeyR');assert.equal(await p.ev('wl.io.read().steps'),3);
    await p.ev('wl.step(4)');
    const exact=await p.ev(`wl.world.snapshot().then(s=>{
      const same=(a,b)=>a.byteLength===b.byteLength&&a.every((v,i)=>v===b[i]);
      const bytes=a=>new Uint8Array(a);
      return [same(s.clock.state,expected.clock.state),same(s.compute.data[0],expected.compute.data[0]),
        same(bytes(s.cloud.particles),bytes(expected.cloud.particles)),
        same(bytes(s.cloud.history),bytes(expected.cloud.history)),s.ticks];
    })`);
    assert.deepEqual(exact,[true,true,true,true,7]);
    const b=await p.pixels();
    assert.ok(a.length>0&&Buffer.from(a).equals(Buffer.from(b)));
  });
});
