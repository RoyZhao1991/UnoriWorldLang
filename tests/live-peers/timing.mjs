import assert from 'node:assert/strict';
import {visit} from './runner.mjs';
import {validate,consistent} from './preflight.mjs';

// Executed in a fresh page with no WebGPU observers. The last result of
// warmup and of each timed block is hashed outside of all samples. Rotate
// the first pose so those three checks cover three distinct results.
async function sample(settings,reverse){
  const {states,rounds,batch}=settings;
  const {rebuild,run,read,wait,errors}=window.live;
  const before=await read(),blocks=[];
  for(const [b,width] of (reverse?[batch,1]:[1,batch]).entries()){
    const samples=[],start=b+1;
    for(let j=0;j<states*rounds;j+=width){
      const t=performance.now();
      let build=0;
      for(let k=0;k<width;k++){
        const i=(start+j+k)%states;
        const a=performance.now();await rebuild(i);build+=performance.now()-a;
        run(i);
      }
      const submit=performance.now()-t;
      await wait();
      const elapsed=performance.now()-t;
      samples.push([build,submit,elapsed].map(ms=>Math.round(1000*ms)));
    }
    blocks.push({width,start,samples,after:await read()});
  }
  return {before,blocks,errors,pool:window.live.pool};
}

export const settings={states:3,rounds:6,batch:3};
export async function measure(fixture,verified){
  const {base}=fixture,checks=[],rows=[];
  // Reconfirm the archived full-output hashes and uploads immediately
  // before measurement. Plain pages then run with no validation scripts.
  await visit(fixture,Object.keys(base.versions),true,null,v=>checks.push(v));
  assert.deepEqual(validate(fixture,checks),verified.trace.frames);
  assert.deepEqual(checks[0].device,verified.device);
  for(const [i,order] of base.orders.entries()){
    await visit(fixture,order,false,null,async(v,p)=>{
      consistent(fixture,v,verified.device);
      const info=await p.ev('('+sample+')('+JSON.stringify(settings)+','+!!(i%2)+')',180000);
      const row={...v,...info};
      validateVisit(fixture,verified,row,i);
      rows.push(row);
    });
    console.log(new Date().toISOString(),order.join(' '));
  }
  return {utc:new Date().toISOString(),checks,rows};
}

function validateVisit(fixture,verified,r,i){
  const {states,batch,rounds}=settings,outputs=verified.trace.frames.map(row=>row.output);
  consistent(fixture,r,verified.device);
  assert.deepEqual(r.trace,{});
  assert.equal(r.cores,verified.cores);
  assert.equal(r.pool.workers,verified.pool.workers);
  assert.equal(r.pool.transferred*verified.pool.builds,verified.pool.transferred*r.pool.builds);
  assert.equal(r.pool.builds,states*(1+2*rounds));
  assert.equal(r.pool.ranges,r.pool.workers*r.pool.builds);
  assert.equal(r.pool.unavailable,0);
  assert.equal(r.before,outputs.at(-1));
  assert.deepEqual(r.blocks.map(b=>b.width),i%2?[batch,1]:[1,batch]);
  for(const [j,b] of r.blocks.entries()){
    assert.equal(b.start,j+1);assert.equal(b.after,outputs[j]);
    assert.equal(b.samples.length,states*rounds/b.width);
    for(const row of b.samples){
      assert.equal(row.length,3);
      assert.ok(row.every(Number.isSafeInteger));
      const [build,submit,elapsed]=row;
      assert.ok(build>0&&build<=submit&&submit<=elapsed);
    }
  }
}
function stats(values){
  const a=values.toSorted((x,y)=>x-y),q=p=>a[Math.ceil(p*a.length)-1];
  return {n:a.length,median:(a[(a.length-1)>>1]+a[a.length>>1])/2,p95:q(.95),p99:q(.99)};
}

export function auditTiming(fixture,verified,data){
  const {base}=fixture,{checks,rows}=data,ids=Object.keys(base.versions);
  assert.deepEqual(validate(fixture,checks),verified.trace.frames);
  assert.deepEqual(checks[0].device,verified.device);
  assert.deepEqual(rows.map(v=>v.id),base.orders.flat());
  for(const [i,r] of rows.entries())validateVisit(fixture,verified,r,Math.floor(i/ids.length));
  const result={};
  for(const {id,trace} of checks){
    const list=rows.filter(v=>v.id===id),{batch}=settings;
    const samples=(width,visits=list)=>visits.flatMap(v=>v.blocks.find(b=>b.width===width).samples);
    const rate=visits=>{
      const rows=samples(batch,visits);
      return base.settings.count*batch*rows.length/rows.reduce((sum,r)=>sum+r[2],0);
    };
    const single=samples(1);
    result[id]={millionTargetsPerSecond:rate(list),visits:list.map(r=>rate([r])),
      latencyUs:stats(single.map(r=>r[2])),buildUs:stats(single.map(r=>r[0])),
      submitUs:stats(single.map(r=>r[1])),batchUs:stats(samples(batch).map(r=>r[2])),
      startupMs:stats(list.map(r=>r.first)),warmupMs:stats(list.map(r=>r.warmup)),
      navigationThroughWarmupMs:stats(list.map(r=>r.navigation)),
      workers:verified.pool.workers,hostTransferBytes:verified.pool.transferred/verified.pool.builds,
      liveBytes:trace.allocations.liveBytes,peakBytes:trace.allocations.peakBytes,
      uploadPerFrame:trace.frames[0].uploads.reduce((n,w)=>n+w.bytes,0)};
  }
  return {result,caution:'108 single waits per engine. Single P99 is the second largest sample. Batch P99 is the maximum. Each batch contains three independent full rebuilds. Only the solver workload is measured.'};
}
