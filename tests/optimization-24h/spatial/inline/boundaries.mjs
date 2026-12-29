// All input statements and subexpressions are frozen. Only complete body
// replacement is permitted. Iterator counts include every visit to the
// original caller's statement list, excluding post-expansion replacements.
import {optimize as reference,irSize} from '../../../../src/opt.mjs';
import {optimize as candidate} from '../../../../../inline/src/opt.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {shape,scenarios} from './bodies.mjs';
function audit(params){
  const rows=[reference,candidate].map(optimize=>{
    const {visits,m}=shape(...params);
    const expected=irSize(m);visits.passes=0;visits.nodes=0;
    optimize(m,{inline:true});
    assert.equal(m.stats.irBefore,expected);
    const calls=m.exports.root.body.filter(s=>s.o==='call').length;
    const text=JSON.stringify(m.funcs,(k,v)=>k==='fn'?v.name:v);
    return {visits,calls,stats:m.stats,digest:createHash('sha256').update(text).digest('hex')};
  });
  for(const k of ['calls','stats','digest'])assert.deepEqual(rows[0][k],rows[1][k]);
  assert.ok(rows[0].visits.passes>=rows[1].visits.passes);
  return {params,...rows[1],visits:rows.map(r=>r.visits)};
}
const rows=scenarios.map(audit);
assert.deepEqual(rows.slice(0,6).map(r=>r.calls),[0,2,0,0,2,0]);
assert.ok(rows[5].visits[0].passes>10*rows[5].visits[1].passes);
assert.equal(rows.find(r=>r.params[3]==='growth').calls,2);
assert.equal(rows.at(-1).stats.checksAfter,2);
console.log(JSON.stringify(rows));
