import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {build,diagnose,run,VIEW,ROOT} from './util.mjs';
import {rankShape} from '../src/rank.mjs';

test('global compute operators type check keys, target, clock and buffer size',()=>{
  const base='storage xy:[vec2;31]\nstorage values:[f32;31]\nstorage ids:[i32;31]\n';
  for(const code of [
    'compute rank tick -> ids = argsort(xy)',
    'compute rank tick -> ids = argsort(xy.z)',
    'compute rank tick -> ids = argsort(xy.xy)',
    'compute rank tick -> ids = argsort(notThere)',
    'compute rank tick -> ids = argsort(values.x)',
    'compute rank tick -> ids = argsort(ids)',
    'compute rank tick -> values = argsort(xy.x)',
    'compute rank tick -> ids = argsort(xy.x,unstable)',
    'storage short:[i32;30]\ncompute rank frame -> short = argsort(xy.x)',
    'compute seed(i) frame -> values{return f32(i)}\ncompute rank tick -> ids = argsort(values)',
    'compute rank frame -> ids = argsort(xy.y)\ncompute cycle(i) tick -> ids{return i}',
    'state out:[i32;31]=[0;31]\nstorage mirror:[i32;31] from out\ncompute rank start -> mirror = argsort(values)'
  ])assert.ok(diagnose(base+code+VIEW).some(d=>d.severity==='error'||d.code?.startsWith('E')),code);
});

test('the lowered plan keeps logical length and charges padded backing storage',()=>{
  const c=build('storage keys:[f32;259]\nstorage ids:[i32;259]\ncompute order start -> ids = argsort(keys)');
  const plan=c.meta.compute;
  assert.equal(plan.buffers[1].count,259);
  assert.equal(plan.buffers[1].capacity,512);
  assert.deepEqual(plan.jobs[0].rank.stages,[[0,0],[512,256],[512,0]]);
  assert.equal(rankShape(4194240).stages.length,120);
});

test('configured library constants cannot be overwritten by compiler-owned runtime options',()=>{
  const fixture=join(ROOT,'lib','local-test-options.wl');
  const p=run(`use u from "std/local-test-options" with {VIEWS:7,FIELD_BOXES:9}
    state result:i32=0
    on start {result=u.VIEWS*100+u.FIELD_BOXES}`,1,{},{
    [fixture]:'@option(1)\npub const VIEWS:i32=2\n@option(1)\npub const FIELD_BOXES:i32=8'
  });
  assert.equal(p.state('main.result'),709);
});
