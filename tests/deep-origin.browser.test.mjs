import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {replay} from './beam-cost.mjs';

test('07.03 reserving closed-medium capacity in a deep-only program keeps both origin functions and the same image',async t=>{
  const run=await harness(t),frames=[];
  const s=readFileSync(new URL('../acceptance/07/mirror-deep.wl',import.meta.url),'utf8');
  for(const source of [s,s.replace('rayMedia:true','rayMedia:true,rayMediumDepth:2,rayOriginSolids:4')]){
    await run({source},async p=>{
      frames.push(await p.ev('('+replay+')(1,320,180)'));
    });
  }
  assert.deepEqual(frames[0],frames[1]);
});
