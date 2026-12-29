import test from 'node:test';
import assert from 'node:assert/strict';
import {planKeySharing} from '../../../src/shared-keys.mjs';
import {build} from './harness.mjs';
import {inspectPlan} from './sharing/plan.mjs';
import {traps} from './sharing/traps.mjs';

test('only the same immutable local and ordered word projection can share a key',()=>{
  inspectPlan(planKeySharing);
});

test('a wrapped tag, partial trap, cold restart or unread field never publishes stale results',()=>{
  const record=traps(true,(program,options)=>[
    build(program,{...options,opt:false}),build(program,options)
  ]);
  assert.equal(record.trace[1].version,1);
  assert.deepEqual(record.trace[3].generations[1],[4,3,3]);
  assert.deepEqual(record.trace.at(-1).generations[1],[5,5,5]);
});
