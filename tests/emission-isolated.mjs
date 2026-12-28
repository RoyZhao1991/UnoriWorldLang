// Each timed process imports one compiler only. Reverse the order of the
// programs in the second half. Measure one initial and 32 warm builds per input.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {loader,entries} from './emission-worker.mjs';
const ROOT=fileURLToPath(new URL('..',import.meta.url));
const [base,revision,out=join(ROOT,'evidence/sunpath/isolated.json')]=process.argv.slice(2);
const sequence='01101001';
if(base==='--worker'){
  const build=await loader(resolve(revision)),rows={};
  for(const path of Number(out)?entries.toReversed():entries){
    const {bytes,digest,elapsed}=build(path);
    const samples=[];
    for(let i=-5;i<32;i++){
      const v=build(path);assert.equal(v.digest,digest);assert.equal(v.bytes,bytes);
      if(i>=0)samples.push({elapsed:v.elapsed,phases:v.phases});
    }
    rows[path]={bytes,digest,first:elapsed,samples};
  }
  console.log(JSON.stringify(rows));
}else{
  if(base)assert.match(revision,/^[0-9a-f]{40}$/);
  const data=base?{node:process.version,revision,rounds:[...sequence].map((k,i)=>({k,rows:JSON.parse(execFileSync(process.execPath,
    [process.argv[1],'--worker',k==='0'?base:ROOT,String(+(i>=4))],{encoding:'utf8'}))}))}:JSON.parse(readFileSync(out));
  assert.equal(data.rounds.map(r=>r.k).join(''),sequence);
  const build=await loader(ROOT);
  const q=(a,p=.5)=>a.slice().sort((x,y)=>x-y)[Math.ceil(p*a.length)-1];
  for(const path of entries){
    const {digest,bytes}=build(path);
    for(const [i,r] of data.rounds.entries()){
      assert.deepEqual(Object.keys(r.rows),i<4?entries:entries.toReversed());
      const s=r.rows[path];
      assert.equal(s.digest,digest);assert.equal(s.bytes,bytes);
      assert.ok(s.first>0&&Number.isFinite(s.first));assert.equal(s.samples.length,32);
    }
    for(const k of ['0','1']){
      const rounds=data.rounds.filter(r=>r.k===k).map(r=>r.rows[path]);
      const samples=rounds.flatMap(s=>s.samples),times=samples.map(x=>x.elapsed);
      assert.ok(times.length===128&&times.every(t=>t>0&&Number.isFinite(t)));
      const phases=Object.fromEntries(Object.keys(samples[0].phases).map(p=>[p,q(samples.map(x=>x.phases[p]))]));
      console.log(JSON.stringify({path,k,bytes,phases,first:rounds.map(r=>r.first),rounds:rounds.map(r=>q(r.samples.map(x=>x.elapsed))),p50:q(times),p95:q(times,.95),p99:q(times,.99)}));
    }
  }
  if(base)writeFileSync(out,JSON.stringify(data)+'\n',{flag:'wx'});
}
