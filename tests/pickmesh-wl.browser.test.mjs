import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {source,probes,reference} from './pickmesh-wl-reference.mjs';

test('09.01 original mesh hits match exhaustive world triangles on both layers, through rotations, clips and misses',async t=>{
  const expected=reference();
  assert.deepEqual(expected.map(h=>h[0]),[2080,6176,6176,-1,-1,2081,2082,2083,2081,2080,-1,0,4095,-1,-1]);
  await (await harness(t))(source,async p=>{
    const step=values=>p.ev(`(async()=>{wl.io.write(${JSON.stringify(values)});await wl.step(1);return wl.io.read().hit})()`);
    const bytes=()=>p.ev('wl.world.compute.stats.downloaded');
    const initial=await bytes();
    let maxError=0;
    for(const [k,[rayOrigin,rayVector,clip=[.001,256]]] of probes.entries()){
      const hit=await step({free:true,rayOrigin,rayVector,clip});
      const ref=expected[k],info='ray '+k+' gave '+hit+' vs '+ref;
      assert.deepEqual([hit[0],hit[2],hit[3]],[ref[0],ref[2],ref[3]],info);
      const err=Math.abs(hit[1]-ref[1]);
      assert.ok(err<.0001,info);
      maxError=Math.max(maxError,err);
    }
    t.diagnostic(probes.length+' rays, max distance error '+maxError);
    assert.equal(await bytes()-initial,16*probes.length);
    const cursor=[.037/80,.117/80];
    const hit=await step({free:false,cursor});
    assert.deepEqual([hit[0],hit[2]],[expected[0][0],expected[0][2]]);
    assert.deepEqual(await step({active:false,cursor:[2,0]}),hit);
    assert.equal(await bytes()-initial,16*(probes.length+1));
    assert.equal((await step({active:true}))[0],-1);
    await p.ev(`wl.push('pointer',1,${cursor[0]},${cursor[1]},0,0,0);true`);
    assert.deepEqual(await step({}),hit);
    assert.deepEqual(await step({free:true,rayOrigin:probes[1][0],rayVector:probes[1][1]}).then(h=>[h[0],h[2]]),[6176,290]);
    await p.pixels();
    const {instances,triangles}=await p.ev('wl.stats().views[0]');
    assert.deepEqual([instances,triangles],[8192,4915200]);
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  });
});
