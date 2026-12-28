// Four matched rounds per pair. Each ABBA/BAAB group has its own browser.
// The two passes reverse both resolution order and competitor order.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {digest} from '../scatter-beam.mjs';
import {keys} from '../orbit-peer/build.mjs';
import {timed,schedule,analyze} from '../orbit-peer/timings.mjs';
import {bind} from '../industry-orbit/build.mjs';
import {checkMotion,checkSetup} from '../industry-orbit/verify.mjs';
import {build,hash,folder} from './build.mjs';
import {gate,serve} from '../orbit-optimization/quality.mjs';

const [mode='--audit',dir=join(folder,'commands')]=process.argv.slice(2);
assert.ok(['--measure','--audit'].includes(mode));
const widths=[1920,3840],peers=['babylon','three'],fixtures=new Map();
for(const w of widths){
  const f=await build(w),quality=await gate(f,dir);
  assert.equal(quality.runs.world.bytes.tileOnlyBytes,w*(w*9/16)*4*4);
  assert.deepEqual(f.header.controls,Array(7).fill(keys).flat());
  for(const id of ['world',...peers]){
    const s=quality.runs[id];
    assert.equal(s.checked,112);
    assert.deepEqual(s.frames,f.world.frames);
  }
  fixtures.set(w,{f,quality});
}
const path=(id,w,reverse)=>join(dir,id+'-'+(reverse?'repeat':'times')+'-'+w+'.json');
if(mode==='--measure'){
  for(const id of peers)for(const w of widths)for(const pass of [false,true])
    assert.ok(!existsSync(path(id,w,pass)),'use an empty timing directory');
}
async function pair(w,id,reverse){
  const {f,quality}=fixtures.get(w),file=path(id,w,reverse);
  const order=schedule.map(v=>v==='world'?v:id);
  const header={id,w,reverse,quality:hash(quality),keys,order,timing:digest(timed.toString())};
  if(mode==='--measure'){
    assert.ok(!existsSync(file));
    const runs=[];
    for(const startAt of [0,4])await serve(id)(w,f.pages,async open=>{
      for(let j=startAt;j<startAt+4;j++){
        const key=order[j];
        await open(key,async(p,start)=>{
          const setup=await bind(key,p,w,start);
          checkSetup(key,setup);
          const count=()=>p.ev('globalThis.wl?.renderer.gpuTimes.length??0');
          const before=await count();
          const flip=!!((j+(j>>2))%2);
          const samples=await p.ev('('+timed+')('+JSON.stringify(keys)+','+flip+')',120000);
          const after=await count();
          runs.push({id:key,...setup,before,after,samples});
        });
      }
    },process.env.WL_PEER_MODULES);
    writeFileSync(file,JSON.stringify({header,runs,compileMs:f.compileMs,utc:new Date().toISOString()})+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(file)),copy=structuredClone(data);
  for(const {quality:q} of fixtures.values())assert.ok(Date.parse(data.utc)>Date.parse(q.utc));
  assert.ok(data.compileMs>0&&Number.isFinite(data.compileMs));
  for(const run of copy.runs){
    checkSetup(run.id,run);
    assert.deepEqual(run.features.enabled.toSorted(),f.setup[run.id].features.enabled.toSorted());
    assert.ok(run.before>=0&&run.after>=run.before&&run.after-run.before<=(run.id==='world'?2:0));
    for(const {rows} of run.samples)for(const row of rows)row[2]=checkMotion(row[2]);
  }
  const result=analyze(copy,{data:quality.runs},header,id);
  if(mode==='--measure')console.log(new Date().toISOString(),w,id,reverse,result.ratio);
  return data;
}

const pairs=new Map();
for(const pass of [false,true]){
  for(const id of pass?peers.toReversed():peers)for(const w of pass?widths.toReversed():widths){
    const data=await pair(w,id,pass);
    const k=id+w;
    if(!pass){pairs.set(k,[data]);continue;}
    assert.ok(Date.parse(data.utc)>Date.parse(pairs.get(k)[0].utc));
    pairs.get(k).push(data);
  }
}
function stats(samples){
  const v=samples.toSorted((a,b)=>a-b),n=v.length;
  return {n,median:(v[(n-1)>>1]+v[n>>1])/2,p95:v[Math.ceil(.95*n)-1],p99:v[Math.ceil(.99*n)-1]};
}
for(const w of widths)for(const id of peers){
  const raw=pairs.get(id+w),{quality}=fixtures.get(w);
  const aggregate=key=>{
    const runs=raw.flatMap(r=>r.runs.filter(s=>s.id===key));
    const rows=(list,n)=>list.flatMap(r=>r.samples.find(s=>s.n===n).rows);
    const rate=list=>{
      const batch=rows(list,8);
      return 8000*batch.length/batch.reduce((s,row)=>s+row[1],0);
    };
    const single=rows(runs,1),batches=rows(runs,8);
    assert.equal(single.length,256);assert.equal(batches.length,64);
    return {fps:rate(runs),rounds:[0,2,4,6].map(i=>rate(runs.slice(i,i+2))),
      submitMs:stats(single.map(r=>r[0])),latencyMs:stats(single.map(r=>r[1])),
      batchMs:stats(batches.map(r=>r[1])),bootMs:stats(runs.map(r=>r.boot)),
      liveBytes:quality.runs[key].bytes.liveBytes,tileBytes:quality.runs[key].bytes.tileOnlyBytes,
      readbacks:runs.map(r=>r.after-r.before)};
  };
  const world=aggregate('world'),other=aggregate(id);
  const ratio=world.fps/other.fps,rounds=world.rounds.map((v,i)=>v/other.rounds[i]);
  console.log(JSON.stringify({w,id,world,other,ratio,rounds,wins:rounds.filter(v=>v>1).length,
    stageThresholdMet:ratio>=1.5,compileMs:raw.map(s=>s.compileMs)}));
}
