import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';

test('AI trial B first submission ranks 257 actual GPU lanes, midpoint ties, endpoints and overshoot',async t=>{
  const run=await harness(t);
  await run(new URL('../trials/nearest/attempt1.wl',import.meta.url),async p=>{
    const values=[0,16,-16,100,-70,1/16,-1/16,-15.9375,15.9375,7,-5.375,3.061,3.063];
    for(const x of values){
      await p.ev('wl.io.write({target:'+x+'});wl.step(1)');
      let nearest=0;
      for(let i=1;i<257;i++)if(Math.abs(x-(i-128)/8)<Math.abs(x-(nearest-128)/8))nearest=i;
      assert.equal(await p.ev('wl.io.read().closest'),nearest,'target '+x);
    }
  });
});
