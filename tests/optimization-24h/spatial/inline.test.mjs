import assert from 'node:assert/strict';
import test from 'node:test';
import {optimize,irSize} from '../../../src/opt.mjs';
import {shape,scenarios} from './inline/bodies.mjs';

test('inlining uses the correct immutable body before and after expansion',()=>{
  const states=scenarios.map(args=>{
    const {visits,m}=shape(...args);
    const before=irSize(m);
    visits.passes=0;
    optimize(m,{inline:true});
    assert.equal(m.stats.irBefore,before);
    const calls=m.exports.root.body.filter(s=>s.o==='call').length;
    return {calls,visits,key:args[3],stats:m.stats};
  });
  assert.deepEqual(states.slice(0,6).map(s=>s.calls),[0,2,0,0,2,0]);
  assert.ok(states[5].visits.passes<=6);
  assert.equal(states.find(s=>s.key==='growth').calls,2);
  const checked=states.find(s=>s.key==='checked');
  assert.equal(checked.stats.checksBefore,1);
  assert.equal(checked.stats.checksAfter,2);
});

test('without inlining the original IR size and call sites remain',()=>{
  const {m}=shape(8,512,128);
  const before=irSize(m);
  optimize(m,{inline:false});
  assert.equal(m.stats.irBefore,before);
  assert.equal(m.stats.irAfter,before);
  assert.equal(m.exports.root.body.filter(s=>s.o==='call').length,128);
});
