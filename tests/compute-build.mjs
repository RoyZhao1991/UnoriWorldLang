// The initial and live trees use identical temporary layouts. Process
// startup, module loading and hashing are outside the measured intervals.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {digest} from './pick-engines-model.mjs';
import {replay} from './pick-history.mjs';

const [mode,file=join(ROOT,'evidence/pick/build.json')]=process.argv.slice(2);
assert.ok(['--audit','--run'].includes(mode));
const ids=['09.01','02.07','10.01'];
const versions=[...'01101001'].map(i=>Number(i)?'live':'initial');
const script=`
import {compile} from './src/compile.mjs';
import {webPage} from './src/web.mjs';
import {validate} from './verify/index.mjs';
import {digest} from './tests/pick-engines-model.mjs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const rows={};
for(const id of ids){
  const path=join(process.cwd(),'acceptance',id.slice(0,2),id+'.wl');
  let hash,bytes;
  const times=[];
  for(let i=-6;i<32;i++){
    const start=performance.now();
    const c=compile(path,{portable:true,release:true,verify:validate});
    const mid=performance.now();
    const page=webPage(c);
    const end=performance.now();
    assert.equal(c.proof.ok,true);
    const sha=digest(page);
    if(i===-6){hash=sha;bytes=Buffer.byteLength(page);}
    assert.equal(sha,hash);
    if(i>=0||i===-6)times.push([mid-start,end-start]);
  }
  rows[id]={hash,bytes,times};
}
console.log(JSON.stringify(rows));`;
function order(i){return i<4?ids:ids.toReversed();}
const capture=mode==='--run';
const data=capture?{node:process.version,worker:digest(script),runs:versions.map((name,i)=>({
  name,rows:replay(name,'const ids='+JSON.stringify(order(i))+';'+script)
}))}:JSON.parse(readFileSync(file));
const releases=JSON.parse(readFileSync(join(ROOT,'evidence/pick/playback.json'))).header.builds;
assert.equal(data.worker,digest(script));
assert.deepEqual(data.runs.map(r=>r.name),versions);
const traces=new Set();
for(const [i,{name,rows}] of data.runs.entries()){
  assert.deepEqual(Object.keys(rows),order(i));
  for(const id of ids){
    const {hash,bytes,times}=rows[id];
    assert.equal(hash,releases[id].release[Number(name==='live')]);
    assert.ok(bytes>0&&times.length===33);
    const trace=digest(JSON.stringify(times));
    assert.ok(!traces.has(trace));traces.add(trace);
    for(const [compile,total] of times)assert.ok(Number.isFinite(total)&&compile>0&&total>compile);
  }
}
function stats(values){
  values.sort((a,b)=>a-b);
  return [.50,.95,.99].map(p=>+values[Math.ceil(values.length*p)-1].toFixed(3));
}
for(const id of ids)for(const name of ['initial','live']){
  const runs=data.runs.filter(r=>r.name===name).map(r=>r.rows[id]);
  const warm=runs.flatMap(r=>r.times.slice(1));
  assert.equal(warm.length,128);
  assert.equal(new Set(runs.map(r=>r.bytes)).size,1);
  console.log(JSON.stringify({id,name,bytes:runs[0].bytes,first:stats(runs.map(r=>r.times[0][1]))[0],
    compile:stats(warm.map(t=>t[0])),standalone:stats(warm.map(t=>t[1]))}));
}
if(capture)writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
