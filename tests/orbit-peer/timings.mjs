// Draw the same key sequence in both engines. Readbacks and observers
// never run on timing pages. Each row includes a completed queue fence.
import {join} from 'node:path';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {digest} from '../scatter-beam.mjs';
import {keys,controls,makePages,ready} from './build.mjs';
import {session} from './host.mjs';
export async function timed(sequence,reverse){
  const {draw,state,device}=app;
  if(globalThis.readOrbit||globalThis.orbitBytes)throw Error('instrumented timing page');
  const q=device.queue;
  for(const k of sequence)draw(k);
  await q.onSubmittedWorkDone();
  const samples=[];
  let tick=0;
  for(const n of reverse?[8,1]:[1,8]){
    const rows=[];
    for(let i=0;i<(n===1?32:8);i++){
      const start=performance.now();
      for(let j=0;j<n;j++)draw(sequence[(tick++)%sequence.length]);
      const submit=performance.now();
      await q.onSubmittedWorkDone();
      rows.push([submit-start,performance.now()-start,state()]);
    }
    samples.push({n,rows});
  }
  if(globalThis.wl&&(wl.trap||wl.lost||wl.renderScale!==1||wl.renderer.errors.length)||
      globalThis.errs?.length)throw Error('invalid device');
  return samples;
}
export const schedule=['world','babylon','babylon','world','babylon','world','world','babylon'];
function stats(list){
  const a=list.slice().sort((x,y)=>x-y);
  const p=x=>a[Math.ceil(a.length*x)-1];
  return {n:a.length,median:(a[a.length/2-1]+a[a.length/2])/2,p95:p(.95),p99:p(.99)};
}
export function analyze(data,gate,header,peer='babylon'){
  assert.deepEqual(data.header,header);
  const {runs}=data;
  assert.deepEqual(runs.map(r=>r.id),schedule.map(id=>id==='world'?id:peer));
  for(const [i,r] of runs.entries()){
    assert.deepEqual(r.device,gate.data.world.device);
    assert.ok(r.boot>0);
    assert.deepEqual(r.samples.map(t=>t.n),(i+(i>>2))%2?[8,1]:[1,8]);
    const tick=controls();
    for(const k of keys)tick(k);
    let step=0;
    for(const {n,rows} of r.samples){
      assert.equal(rows.length,n===1?32:8);
      for(const [cpu,latency,state] of rows){
        assert.ok(cpu>=0&&cpu<=latency&&latency>0);
        let target;
        for(let j=0;j<n;j++)target=tick(keys[(step++)%keys.length]);
        assert.deepEqual(state,target);
      }
    }
  }
  function result(id){
    const list=runs.filter(x=>x.id===id);
    const rows=(set,n)=>set.flatMap(x=>x.samples.find(y=>y.n===n).rows);
    const fps=set=>{const a=rows(set,8);return 8000*a.length/a.reduce((s,r)=>s+r[1],0);};
    return {latency:stats(rows(list,1).map(x=>x[1])),submit:stats(rows(list,1).map(x=>x[0])),
      fps:fps(list),rounds:[fps(list.slice(0,2)),fps(list.slice(2))],boot:list.map(x=>x.boot),
      active:gate.data[id].bytes.liveBytes};
  }
  const world=result('world'),baseline=result(peer);
  return {w:header.w,ratio:world.fps/baseline.fps,world,[peer]:baseline};
}
export async function timings(mode,w,dir,gate,modules,options={}){
  const {pages,info,compileMs}=makePages(w,false,options);
  const file=join(dir,'times-'+w+'.json');
  const header={w,info,probe:digest(timed.toString()),quality:gate.summary.framesDigest,keys};
  if(mode==='measure'){
    assert.ok(!existsSync(file));
    const data={header,utc:new Date().toISOString(),compileMs,runs:[]};
    try{
      for(const offset of [0,4])await session(w,pages,async open=>{
        for(let i=offset;i<offset+4;i++){
          const id=schedule[i];
          await open(id,async(p,start)=>{
            const setup=await ready(id,p,w,start);
            const samples=await p.ev('('+timed+')('+JSON.stringify(keys)+','+((i+(i>>2))%2)+')',120000);
            data.runs.push({id,...setup,samples});
          });
        }
      },modules);
    }finally{writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});}
  }
  return analyze(JSON.parse(readFileSync(file)),gate,header);
}
