import assert from 'node:assert/strict';
import {direct,texts} from './laws.mjs';
import {samples,min,nrm} from './cases.mjs';
import {exact} from './reference.mjs';
import {sha} from './base/tests/optimization-24h/spatial/harness.mjs';
const names=['old','nested','reuse','selective'];
const apps=names.flatMap(name=>[true,false].map(opt=>direct(name,opt)));
const counts={},axes={},range=[],badAreas={tiny:0,huge:0};
let total=0;
for(const row of samples()){
 const v=row.map(Math.fround);
 const reference=exact(v),key=reference[0];
 for(const p of apps){
  const result=p.run(v);
  if(!result.every((x,i)=>Object.is(x,reference[i]))){
   console.error(total,p.meta.kind,p.meta.opt,v,result,reference);
   assert.deepEqual(result,reference);
  }
  assert.ok(apps[0].state.equals(p.state));
 }
 counts[key]=(counts[key]??0)+1;
 if(key===0){
  const index=[0,1,2].find(i=>v[i+3]<v[i+6]||v[i+9]<v[i]);
  axes[index]=(axes[index]??0)+1;
 }
 if(key===3&&reference[3]===7)badAreas[reference[2]===0?'tiny':'huge']++;
 range.push(...reference);total++;
}
for(let i=-1;i<=7;i++)assert.ok(counts[i]);
for(const count of [...Object.values(axes),...Object.values(badAreas)])assert.ok(count>0);
// An arithmetic model of flush-to-zero is a counterexample to replacing
// the old sign check with ordering. This is not a GPU execution claim.
const left=nrm,right=nrm+min;
const d=Math.fround(left-right),ftz=v=>Math.abs(v)<nrm?(v<0?-0:0):v;
assert.equal(d,-min);assert.ok(Object.is(ftz(d),-0));
const counterexample={left,right,d,strict:left<right,wasm:d<0,flushZero:ftz(d)<0};
assert.ok(counterexample.strict!==counterexample.flushZero);
const result={utc:new Date(),total,checks:total*apps.length,counts,axes,badAreas,outputs:sha(new Int32Array(range)),counterexample,variants:apps.map(p=>p.meta)};
console.log(JSON.stringify(result));
