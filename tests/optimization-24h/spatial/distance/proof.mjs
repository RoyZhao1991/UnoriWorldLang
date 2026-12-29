import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {measure,check} from '../../../oriented-contact-cases.mjs';
import {groups,exactWitness} from './cases.mjs';
import {make,hashes,project} from './source.mjs';
const out={utc:new Date(),node:process.version,hashes,tests:[]};
const data=Array.from(groups());
for(const opt of [true,false]){
  const [a,b,trace]=[0,1,2].map(version=>make(version,opt));
  const legacy=measure(),byLabel={},digest=createHash('sha256');
  for(const {label,gate,status,words,row,what,kind} of data){
    const sample=byLabel[label]??={total:0,early:0,smallestRatio:null,classifications:{}};
    sample.total++;
    a.run(words);b.run(words);trace.run(words);
    assert.deepEqual(a.state,b.state,label);
    digest.update(b.state);
    const observed=trace.value(3)===19;
    if(gate!==undefined)assert.equal(observed,project!=='normal'&&gate,what??label);
    if(kind!==undefined){assert.equal(b.value(0),0,label);assert.equal(b.value(1),kind,label);}
    if(status!==undefined)assert.equal(b.value(0),status,what);
    if(row)check(legacy,row,b.read());
    const key=b.value(0)+'/'+b.value(1);
    sample.classifications[key]=(sample.classifications[key]??0)+1;
    if(observed){
      sample.early++;
      assert.equal(b.value(0),0);
      assert.equal(b.value(1),0);
      const ratio=exactWitness(words);
      sample.smallestRatio=Math.min(sample.smallestRatio??Infinity,ratio);
    }
  }
  out.tests.push({opt,total:data.length,byLabel,legacy,stateSha:digest.digest('hex'),bytes:[a.bytes,b.bytes]});
}
assert.deepEqual(out.tests[0].byLabel,out.tests[1].byLabel);
assert.equal(out.tests[0].stateSha,out.tests[1].stateSha);
console.log(JSON.stringify(out));
