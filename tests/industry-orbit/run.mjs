// Validate first, then use new pages without observers or readbacks.
// measure and repeat write separate ABBA/BAAB pairs. Running them in
// opposite size order permits a four-round report on the primary widths.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {keys} from '../orbit-peer/build.mjs';
import {schedule,timed,analyze} from '../orbit-peer/timings.mjs';
import {compileMs,version,build,session,bind} from './build.mjs';
import {quality,checkSetup,checkMotion} from './verify.mjs';

const [option='--audit',folder=join(ROOT,'evidence/industry-orbit'),...args]=process.argv.slice(2);
const mode=option.replace(/^--/,'');
assert.ok(['verify','audit-quality','measure','repeat','audit','report'].includes(mode));
const verifyOnly=mode==='verify'||mode==='audit-quality';
const widths=args.length?args.map(Number):verifyOnly?[320,1920,3840]:mode==='repeat'?[3840,1920]:[1920,3840];
const order=schedule.map(id=>id==='world'?'world':'three');

async function paired(w,gate,prefix,record){
  const path=join(folder,prefix+'-'+w+'.json');
  const {pages,info}=build(w,false);
  const header={w,version,info,probe:digest(timed.toString()),quality:gate.summary.full,keys};
  const data=record?{utc:new Date().toISOString(),compileMs,header,runs:[]}:JSON.parse(readFileSync(path));
  if(record){
    assert.ok(!existsSync(path),'Use a fresh archive');
    for(const offset of [0,4])await session(w,pages,async open=>{
      for(let i=offset;i<offset+4;i++){
        const id=order[i];
        await open(id,async(p,start)=>{
          const setup=await bind(id,p,w,start);
          checkSetup(id,setup);
          const clock=()=>p.ev('globalThis.wl?.renderer.gpuTimes.length??0');
          const before=await clock();
          const reverse=!!((i+(i>>2))%2);
          const samples=await p.ev('('+timed+')('+JSON.stringify(keys)+','+reverse+')',120000);
          const after=await clock();
          data.runs.push({id,...setup,before,after,samples});
        });
      }
    });
  }
  const copy=structuredClone(data);
  for(const r of copy.runs){
    checkSetup(r.id,r);
    assert.deepEqual(r.features.enabled.toSorted(),gate.data[r.id].features.enabled.toSorted());
    assert.ok(r.before>=0&&r.after>=r.before&&r.after-r.before<=(r.id==='world'?2:0));
    for(const {rows} of r.samples)for(const row of rows)row[2]=checkMotion(row[2]);
  }
  const result=analyze(copy,gate,header,'three');
  if(record)writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  return {data,result};
}

function aggregate(w,pairs){
  assert.notEqual(pairs[0].data.utc,pairs[1].data.utc);
  assert.deepEqual(pairs[0].data.header,pairs[1].data.header);
  function stats(list){
    const a=list.toSorted((x,y)=>x-y),n=a.length;
    return {n,median:(a[n/2-1]+a[n/2])/2,p95:a[Math.ceil(.95*n)-1],p99:a[Math.ceil(.99*n)-1]};
  }
  function combine(id){
    const runs=pairs.flatMap(p=>p.data.runs.filter(r=>r.id===id));
    const rows=n=>runs.flatMap(r=>r.samples.find(s=>s.n===n).rows);
    const single=rows(1),batches=rows(8);
    assert.equal(single.length,256);assert.equal(batches.length,64);
    return {fps:8000*batches.length/batches.reduce((sum,row)=>sum+row[1],0),
      rounds:pairs.flatMap(p=>p.result[id].rounds),
      latency:stats(single.map(row=>row[1])),submit:stats(single.map(row=>row[0])),
      boot:stats(runs.map(r=>r.boot)),active:pairs[0].result[id].active,
      timerReadbacks:runs.map(r=>r.after-r.before)};
  }
  const world=combine('world'),three=combine('three');
  return {w,ratio:world.fps/three.fps,world,three,compileMs:pairs.map(p=>p.data.compileMs)};
}

if(mode==='audit'&&!args.length)await quality(folder,320,false);
for(const w of widths){
  const gate=await quality(folder,w,mode==='verify');
  if(verifyOnly)console.log(JSON.stringify(gate.summary));
  else if(mode==='report'||mode==='audit'){
    const pairs=await Promise.all(['times','repeat'].map(prefix=>paired(w,gate,prefix,false)));
    console.log(JSON.stringify(aggregate(w,pairs)));
  }else{
    const pair=await paired(w,gate,mode==='repeat'?'repeat':'times',true);
    console.log(JSON.stringify(pair.result));
  }
}
