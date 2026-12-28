import assert from 'node:assert/strict';
import {digest} from '../scatter-beam.mjs';
import {visit} from './session.mjs';
import {ids,orders,versions} from './build.mjs';

// Ordinary pages. Readback starts after the stop timestamp, once per
// block. The three rotation points also make every submitted pose differ
// from its predecessor, including the warmup-to-measurement boundary.
export async function sample(phases,rounds,reverse){
  if(globalThis.readOrbit||globalThis.orbitBytes)throw Error('Instrumented timing page');
  const n=phases.length,blocks=[],queue=app.device.queue;
  async function read(){
    const keys=['lightA','lightB','lightC','lightD'];
    const parts=await Promise.all(keys.map(k=>app.read(k)));
    const field=new Float32Array(parts[0].length*4);
    parts.forEach((a,i)=>field.set(a,i*a.length));
    return new Uint8Array(await crypto.subtle.digest('SHA-256',field)).toHex();
  }
  const before=await read();
  for(const [j,width] of (reverse?[n,1]:[1,n]).entries()){
    const samples=[],start=j+1;
    for(let i=0;i<n*rounds;i+=width){
      const begin=performance.now();
      let state;
      for(let k=0;k<width;k++)state=await app.frame(phases[(start+i+k)%n]);
      const submit=performance.now()-begin;
      await queue.onSubmittedWorkDone();
      const elapsed=performance.now()-begin;
      samples.push([Math.round(submit*1000),Math.round(elapsed*1000),state]);
    }
    blocks.push({width,start,samples,after:await read()});
  }
  return {before,errors:errs,blocks,pool:{...app.pool}};
}
const protocol=(b,data)=>({
  archive:digest(JSON.stringify(data)),code:digest(sample.toString()),orders,
  rounds:Math.ceil(18/b.header.phases.length)
});

function check(row,data,i,rounds){
  const {id,setup,before,blocks,pool,errors}=row;
  const {phases}=data.header,n=phases.length;
  const reference=data.results[id];
  assert.deepEqual(setup.device,reference.setup.device);
  assert.equal(setup.version,versions[id]);
  assert.ok(setup.navigationThroughWarmupMs>0);
  assert.deepEqual(setup.pool,reference.setup.pool);
  assert.ok(!setup.bytes);
  assert.deepEqual(errors,[]);
  const count=rounds*2*n;
  assert.equal(pool.builds,setup.pool.builds+count);
  assert.equal(pool.unavailable,0);assert.equal(pool.workers,setup.pool.workers);
  assert.equal(pool.ranges,pool.workers*pool.builds);
  assert.equal(pool.transferred*setup.pool.builds,setup.pool.transferred*pool.builds);
  assert.equal(before,reference.frames.at(-1).output.hdr32);
  assert.deepEqual(blocks.map(b=>b.width),i%2?[n,1]:[1,n]);
  for(const [j,b] of blocks.entries()){
    assert.equal(b.start,j+1);
    assert.equal(b.after,reference.frames[j].output.hdr32);
    assert.equal(b.samples.length,n*rounds/b.width);
    for(const [k,[submit,elapsed,state]] of b.samples.entries()){
      assert.ok(Number.isSafeInteger(submit)&&Number.isSafeInteger(elapsed)&&submit>0&&elapsed>=submit);
      assert.equal(state,phases[(b.start+(k+1)*b.width-1)%n]);
    }
  }
}
export async function measure(b,data){
  const header=protocol(b,data),rows=[];
  for(const [i,order] of orders.entries()){
    await visit(b,order,false,async(id,setup,p)=>{
      const result=await p.ev('('+sample+')(...'+JSON.stringify([b.header.phases,header.rounds,!!(i%2)])+')',180000);
      const row={id,setup,...result};
      check(row,data,i,header.rounds);rows.push(row);
    });
    console.log('Completed',b.header.w,order.join(' '),new Date().toISOString());
  }
  return {header,rows,utc:new Date().toISOString()};
}
function stats(v){
  const a=v.toSorted((x,y)=>x-y),n=a.length;
  return {n,median:(a[(n-1)>>1]+a[n>>1])/2,p95:a[Math.ceil(n*.95)-1],p99:a[Math.ceil(n*.99)-1]};
}

export function report(b,data,timing){
  const {header,rows}=timing,n=data.header.phases.length;
  assert.deepEqual(header,protocol(b,data));
  assert.deepEqual(rows.map(r=>r.id),orders.flat());
  rows.forEach((r,i)=>check(r,data,Math.floor(i/3),header.rounds));
  const {w,h}=data.header,results={},ratios={};
  for(const id of ids){
    const visits=rows.filter(r=>r.id===id);
    const samples=(v,width)=>v.flatMap(r=>r.blocks.find(b=>b.width===width).samples);
    const single=samples(visits,1),batch=samples(visits,n);
    const rate=v=>{
      const m=samples(v,n);
      return 1e6*n*m.length/m.reduce((s,r)=>s+r[1],0);
    };
    const {setup,frames}=data.results[id];
    results[id]={planesPerSecond:rate(visits),millionTargetsPerSecond:rate(visits)*w*h/1e6,
      roundRates:visits.map(v=>rate([v])),latencyUs:stats(single.map(r=>r[1])),
      submitUs:stats(single.map(r=>r[0])),batchUs:stats(batch.map(r=>r[1])),
      navigationThroughWarmupMs:stats(visits.map(r=>r.setup.navigationThroughWarmupMs)),
      liveBytes:setup.bytes.liveBytes,peakBytes:setup.bytes.peakBytes,
      uploadBytes:frames.map(f=>f.trace.writes.reduce((sum,r)=>sum+r.bytes,0)),
      workers:setup.pool.workers,hostTransferBytes:setup.pool.transferred/setup.pool.builds};
  }
  for(const id of ['babylon','three']){
    const world=results.world,peer=results[id],rounds=world.roundRates.map((v,i)=>v/peer.roundRates[i]);
    ratios[id]={relativeThroughput:world.planesPerSecond/peer.planesPerSecond,
      rounds,wins:rounds.filter(x=>x>1).length};
  }
  return {w,h,batchWidth:n,results,ratios,
    scope:'Cobalt receiver including rebuild, GPU solve, optical sum, 4x HDR and display. No mirror, other panes, full post stack or refresh wait.'};
}
