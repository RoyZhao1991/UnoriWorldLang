// Compare WorldLang separately with each contemporaneous framework.
// Rebuild every page and run the two independent full-frame audits first.
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';

const dir=process.argv[2]??join(ROOT,'evidence/industry-current');
const read=(peer,scope,w)=>JSON.parse(readFileSync(join(dir,peer,scope+'-'+w+'.json')));
const run=(file,...args)=>execFileSync(process.execPath,['tests/'+file+'/run.mjs',...args,'1920','3840'],{encoding:'utf8',cwd:ROOT});
for(const phase of ['cadence','repeat'])run('equation-orbit',phase,'audit',join(dir,'babylon'));
run('industry-orbit','--audit',join(dir,'three'));
function stats(data){
  const a=data.toSorted((a,b)=>a-b),n=a.length;
  const p=f=>a[Math.ceil(f*n)-1];
  return {n,median:(a[n/2-1]+a[n/2])/2,p95:p(.95),p99:p(.99)};
}
function results(id,rows,quality){
  const visits=rows.filter(v=>v.id===id);
  const samples=(runs,n)=>runs.flatMap(run=>run.samples.find(s=>s.n===n).rows);
  const waits=samples(visits,1);
  const throughput=runs=>{
    const s=samples(runs,8);
    assert.equal(s.length,runs.length*8);
    return s.length*8000/s.reduce((t,r)=>t+r[1],0);
  };
  assert.equal(visits.length,8);
  assert.equal(waits.length,256);
  return {fps:throughput(visits),
    rounds:[0,2,4,6].map(k=>throughput(visits.slice(k,k+2))),
    latencyMs:stats(waits.map(r=>r[1])),submitMs:stats(waits.map(r=>r[0])),
    bootMs:stats(visits.map(r=>r.boot)),liveBytes:quality[id].bytes.liveBytes};
}
const pairs=[];
for(const w of [1920,3840]){
  const control=read('babylon','quality',w);
  for(const peer of ['babylon','three']){
    const q=read(peer,'quality',w);
    assert.deepEqual(q.world.device,control.world.device);
    assert.deepEqual(q.world.frames,control.world.frames);
    assert.deepEqual(q.keys,control.keys);
    assert.equal(q.world.frames.length,112);
    // Repeated sessions can only be described as the same program when
    // both adapters and the workload are unchanged, including timing HTML.
    const archived=peer==='babylon'?'equation/orbit/cadence':'industry-orbit';
    const previous=stage=>JSON.parse(readFileSync(join(ROOT,'evidence',archived,stage+'-'+w+'.json')));
    const old=previous('quality');
    const comparable=q.version===old.version&&['world',peer].every(id=>q.info[id]===old.info[id])&&
      q.info.wasm===old.info.wasm&&JSON.stringify(q.world.frames)===JSON.stringify(old.world.frames);
    const sets=['times','repeat'].map(stage=>{
      const s=read(peer,stage,w),base=read('babylon',stage,w);
      assert.equal(s.header.info.world,base.header.info.world);
      assert.equal(s.header.info.wasm,q.info.wasm);
      assert.equal(s.header.quality,base.header.quality);
      assert.ok(Date.parse(q.utc)<Date.parse(s.utc));
      assert.ok(s.compileMs>0);
      return s;
    });
    assert.ok(Date.parse(sets[0].utc)<Date.parse(sets[1].utc));
    const sameCaptureProgram=comparable&&sets.every(({header},i)=>{
      const h=previous(i?'repeat':'times').header;
      return ['world',peer].every(id=>header.info[id]===h.info[id])&&header.probe===h.probe;
    });
    const visits=sets.flatMap(s=>s.runs);
    const world=results('world',visits,q),other=results(peer,visits,q);
    const ratios=world.rounds.map((z,i)=>z/other.rounds[i]);
    pairs.push({work:'equation-orbit',width:w,height:9*w/16,device:q.world.device,
      frames:q.world.frames.length,distinctHDR:new Set(q.world.frames.map(v=>v.hdr)).size,
      sameCaptureProgram,timestamps:sets.map(s=>s.utc),compileMs:sets.map(s=>s.compileMs),peer,version:q.version,
      world,other,relativeThroughput:world.fps/other.fps,ratios,wins:ratios.filter(r=>r>1).length});
  }
}
console.log(JSON.stringify(pairs,null,2));
