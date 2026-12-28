// Each compiler builds the same five programs within the same Node process.
// Keep cold loading separate. Compilation includes verification but not HTML
// packaging or loading the WebGPU device.
import assert from 'node:assert/strict';
import {toolchain,read,base} from './architecture-build.mjs';
import {names,file} from './architecture-replay.mjs';
import {stats} from './beam-cost.mjs';
const corpus=read('compiled').records;
const sequence=['previous','current','current','previous','current','previous','previous','current'];
const nonzero=x=>Number.isFinite(x)&&x>0;
const order=i=>i%2?names.toReversed():names;
async function record(dir){
  const engines={previous:await toolchain(dir),current:await toolchain()};
  const runs=[];
  for(const [i,key] of sequence.entries()){
    const rows=[];
    for(const name of order(i)){
      const {compileMs,c,info}=engines[key].build(file(name));
      assert.deepEqual(info,corpus[file(name)].debug);
      rows.push({name,compileMs,details:c.ms,page:info.page});
    }
    runs.push({key,rows});
  }
  return {base,node:process.version,runs};
}
function summarize(data){
  assert.equal(data.base,base);
  assert.deepEqual(data.runs.map(r=>r.key),sequence);
  for(const [i,r] of data.runs.entries()){
    assert.deepEqual(r.rows.map(m=>m.name),order(i));
    for(const m of r.rows){
      assert.ok(nonzero(m.compileMs));
      assert.equal(m.page,corpus[file(m.name)].debug.page);
    }
  }
  const result={};
  for(const k of ['previous','current']){
    const rows=data.runs.filter(r=>r.key===k).flatMap(r=>r.rows);
    result[k]={pooled:stats(rows.map(m=>m.compileMs)),works:Object.fromEntries(names.map(name=>
      [name,stats(rows.filter(m=>m.name===name).map(m=>m.compileMs))]))};
  }
  return result;
}
const dir=process.argv[2];
const data=dir?await record(dir):read('compiler');
const m=summarize(data);
console.log(JSON.stringify(dir?data:m,null,2));
