import assert from 'node:assert/strict';
import test from 'node:test';
import {summarize,auditLatency} from './engine-latency.mjs';

function fixture(){
  const control=Array.from({length:100},(_,i)=>({frame:i+1,submitMs:i===98?98:i===97?97:1,completeMs:i+1}));
  const rows=control.map(r=>{
    const start=(1n<<55n)+BigInt(r.frame)*100000000n;
    return {...r,passes:1,native:0,compute:0,maps:0,submits:1,
      ns:[String(start),String(start+BigInt(r.frame)*10000n)]};
  });
  return {control,replay:{supported:true,rows}};
}

test('diagnostic tail membership preserves frame pairs and excludes missing timestamps',()=>{
  const data=fixture(),rows=data.replay.rows;
  Object.assign(rows[99],{maps:1,native:1,ns:['0','0']});
  Object.assign(rows[98],{maps:1,native:1,engineNs:rows[98].ns,ns:['0','0']});
  const {control,replay}=summarize(data,100);
  assert.equal(control.metrics.gpuSpanMs,null);
  assert.equal(replay.metrics.gpuSpanMs.n,99);
  assert.equal(replay.metrics.gpuSpanMs.p99,.99);
  assert.deepEqual(replay.gaps.engineTimestamp,[100]);
  assert.deepEqual(replay.enginePairs,[99]);
  assert.deepEqual(replay.tail.p95.frames,[95,96,97,98,99,100]);
  assert.deepEqual(replay.tail.p99,{frames:[99,100],highSubmit:[99],highWait:[100],
    highGpu:[99],noGpu:[100],engineTimestamp:[99,100],mapRequested:[99,100]});
});

test('overlapping render passes use their envelope and rejected pairs never drift',()=>{
  const data=fixture(),rows=data.replay.rows;
  const [a,b]=rows[99].ns.map(BigInt);
  Object.assign(rows[99],{passes:2,submits:2,ns:[a,b,b-400000n,b+100000n].map(String)});
  rows[97].ns=['0','0'];
  const {replay}=summarize(data,100);
  assert.deepEqual(replay.overlapping,[100]);
  assert.equal(replay.metrics.gpuSpanMs.p99,1.1);
  assert.deepEqual(replay.gaps.invalidTimestamp,[98]);
  rows[99].ns=rows[99].ns.map(v=>String(BigInt(v)-100000000n));
  assert.throws(()=>summarize(data,100),/timestamp reused/);
});

test('diagnostic summaries require ordered wall records even without GPU query support',()=>{
  const data=fixture();
  data.replay.supported=false;
  for(const row of data.replay.rows)row.ns=null;
  const {replay}=summarize(data,100);
  assert.equal(replay.metrics.gpuSpanMs,null);
  assert.deepEqual(replay.tail.p99.noGpu,[99,100]);
  assert.equal(replay.gaps.unsupported.length,100);
  data.control[0].frame=2;
  assert.throws(()=>summarize(data,100),/frame order/);
  data.control[0].frame=1;
  data.replay.rows[0].completeMs=0;
  assert.throws(()=>summarize(data,100));
});

test('offline audit checks raw wall samples, coincident tails and exact RGB gates',()=>{
  const trace=fixture();
  trace.summary=summarize(trace,100);
  const sorted=k=>({ms:trace.control.map(f=>f[k]).sort((a,b)=>a-b)});
  const hash='d'.repeat(64);
  const r={frames:100,builds:{driver:hash},order:['test'],profile:true,comparable:true,
    latency:{probe:hash,analysis:hash,traces:{test:trace},
      controlTimings:{test:{submit:sorted('submitMs'),endToEnd:sorted('completeMs')}}},
    devices:{test:{fallback:false}},quality:{test:{frames:[{max:0},{max:0},{max:0}]}}};
  assert.deepEqual(auditLatency(r),{test:trace.summary});
  const broken=mutate=>{
    const d=structuredClone(r);mutate(d);
    assert.throws(()=>auditLatency(d));
  };
  broken(d=>d.latency.controlTimings.test.submit.ms[0]++);
  broken(d=>d.latency.traces.test.summary.replay.tail.p95.highGpu.pop());
  broken(d=>d.quality.test.frames[2].max++);
  broken(d=>d.timings={});
});
