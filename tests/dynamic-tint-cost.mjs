// CLI only, no browser. Measure compiler work and buffer sizes separately
// from frame rates. Inputs are in-memory copies of the archived WL program.
import assert from 'node:assert/strict';
import {mem,src} from './util.mjs';
import {sha} from './engine-queue.mjs';
import {compilers,installed,read,source} from './dynamic-tint-host.mjs';

assert.ok(installed,'requires the shipping compiler with the fallback check');
const code={
  shared:source,
  overwide:source.replace('tint vec4(x,y,','tint vec4(x+1.0,y+1.0,')
};
const schedule=['world','columns','columns','world','columns','world','world','columns'];
const targets=await compilers();
function trial(name,mode){
  const c=targets[mode](mem,{...src(code[name]),portable:true});
  const {insts,morph,columns}=c.meta.layout;
  const gpu=columns?64+4*columns.words:4*(insts.words+morph.words);
  return {name,mode,source:sha(code[name]),wasm:sha(c.wasm),gpu,memory:c.report.memoryBytes,
    layout:c.report.direct,lowerMs:c.ms.lower,totalMs:c.ms.total};
}
const median=a=>{const x=a.toSorted((a,b)=>a-b);return (x[(x.length-1)>>1]+x[x.length>>1])/2;};
const cases=Object.keys(code);
const run=process.argv[2]==='--run';
for(const name of cases)for(const mode of Object.keys(targets))trial(name,mode);
const rows=run?cases.flatMap(name=>schedule.map(k=>trial(name,k))):
  JSON.parse(read('evidence/dynamic-tint/cost.json'));
const summary=[];
for(const name of cases){
  const selected=rows.filter(r=>r.name===name);
  assert.deepEqual(selected.map(r=>r.mode),schedule);
  for(const mode of Object.keys(targets)){
    const set=selected.filter(r=>r.mode===mode);
    const {lowerMs,totalMs,...expected}=trial(name,mode);
    for(const {lowerMs,totalMs,...record} of set){
      assert.deepEqual(record,expected);
      assert.ok(totalMs>=lowerMs&&lowerMs>0);
      if(name==='overwide')assert.equal(record.wasm,selected[0].wasm);
    }
    summary.push({...expected,lowerMs:median(set.map(r=>r.lowerMs)),totalMs:median(set.map(r=>r.totalMs))});
  }
}
assert.equal(rows.length,16);
console.log(JSON.stringify(run?rows:summary,null,2));
