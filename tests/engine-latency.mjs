// WL_CHROMA=1 DENSE=2 node tests/compare-engines.mjs ../speed-ref/node_modules --latency > report.json
// node tests/engine-latency.mjs report.json
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

function distribution(values){
  const a=values.slice().sort((x,y)=>x-y),n=a.length;
  if(!n)return null;
  return {n,median:(a[(n-1)>>1]+a[n>>1])/2,p95:a[Math.ceil(.95*n)-1],p99:a[Math.ceil(.99*n)-1]};
}

// Render spans include any time between passes. Do not subtract them
// from wall latency, correlate separate replays or impute missing pairs.
function analyze(rows,n,supported){
  assert.equal(rows.length,n);
  const control=supported===undefined;
  const gaps={},valid=[],overlapping=[],enginePairs=[];
  function timestamps(ns,n){
    assert.ok(Array.isArray(ns)&&ns.length===n);
    assert.ok(ns.every(v=>typeof v==='string'&&/^[0-9]+$/.test(v)&&BigInt(v)<2n**64n));
  }
  let last=0n;
  const frames=rows.map((row,i)=>{
    const {frame,submitMs,completeMs,ns,passes,native,compute,maps,submits}=row;
    assert.equal(frame,i+1,'frame order or count changed');
    assert.ok(Number.isFinite(submitMs)&&Number.isFinite(completeMs)&&completeMs>=submitMs&&submitMs>=0);
    const sample={frame,submitMs,completeMs,waitMs:completeMs-submitMs};
    if(control){
      assert.equal(ns,undefined);
      return sample;
    }
    assert.ok([passes,native,compute,maps,submits].every(v=>Number.isSafeInteger(v)&&v>=0));
    assert.ok(native<=passes);
    if(supported)timestamps(ns,Math.min(passes,8)*2);
    else assert.equal(ns,null);
    if(row.engineNs){
      timestamps(row.engineNs,2);
      assert.ok(native>0&&maps>0);
    }
    const miss=reason=>{(gaps[reason]??=[]).push(frame);return sample;};
    if(!supported)return miss('unsupported');
    if(!passes||!submits)return miss('noRender');
    if(native&&!(passes===1&&maps===1&&submits===1&&row.engineNs))return miss('engineTimestamp');
    if(compute||passes>8)return miss('incompletePasses');
    const times=(native?row.engineNs:ns).map(BigInt);
    // Distinct passes may overlap on a pipelined GPU. Take the whole
    // envelope, never their sum. Adjacent frames have an explicit fence.
    const ranges=[];
    for(let j=0;j<times.length;j+=2){
      const a=times[j],b=times[j+1];
      if(!a||b<=a)return miss('invalidTimestamp');
      ranges.push({a,b});
    }
    ranges.sort((x,y)=>Number(x.a-y.a));
    const start=ranges[0].a;
    assert.ok(start>=last,'timestamp reused or out of order after a queue fence '+JSON.stringify({frame,native,ns,engineNs:row.engineNs,previousEnd:String(last)}));
    if(ranges.some(({a},j)=>j&&a<ranges[j-1].b))overlapping.push(frame);
    for(const {b} of ranges)if(b>last)last=b;
    if(native)enginePairs.push(frame);
    sample.gpuSpanMs=Number(last-start)/1e6;
    valid.push(sample.gpuSpanMs);
    return sample;
  });
  const metrics={};
  for(const key of ['completeMs','submitMs','waitMs'])metrics[key]=distribution(frames.map(f=>f[key]));
  metrics.gpuSpanMs=distribution(valid);
  const tail={};
  for(const q of ['p95','p99']){
    const slow=frames.filter(f=>f.completeMs>=metrics.completeMs[q]);
    const ids=predicate=>slow.filter(predicate).map(f=>f.frame);
    // Ties are included. The sets can overlap and need not cover the tail.
    tail[q]={frames:ids(()=>true),highSubmit:ids(f=>f.submitMs>=metrics.submitMs[q]),
      highWait:ids(f=>f.waitMs>=metrics.waitMs[q])};
    if(!control)Object.assign(tail[q],{
      highGpu:ids(f=>f.gpuSpanMs!==undefined&&f.gpuSpanMs>=metrics.gpuSpanMs[q]),
      noGpu:ids(f=>f.gpuSpanMs===undefined),
      engineTimestamp:ids(f=>rows[f.frame-1].native>0),
      mapRequested:ids(f=>rows[f.frame-1].maps>0)
    });
  }
  return {metrics,tail,...(control?{}:{gaps,enginePairs,overlapping})};
}

export function summarize({control,replay},n){
  assert.ok(Number.isInteger(n)&&n>=1&&n<=128);
  assert.equal(typeof replay.supported,'boolean');
  return {
    control:analyze(control,n),
    replay:analyze(replay.rows,n,replay.supported),
    interpretation:'Separate runs. High means at or above the same percentile in that run. Wait spans draw return to queue callback. CPU and GPU can overlap. Tail sets describe coincidences, not additive costs or causes.'
  };
}

export function auditLatency(r){
  assert.ok(r.profile&&r.comparable&&!r.timings);
  assert.deepEqual(Object.keys(r.latency.traces),r.order);
  assert.equal(new Set(r.order).size,r.order.length);
  for(const digest of [r.latency.probe,r.latency.analysis,...Object.values(r.builds)])
    assert.match(digest,/^[0-9a-f]{64}$/);
  const results={};
  for(const engine of r.order){
    assert.deepEqual(r.devices[engine],r.devices[r.order[0]]);
    assert.equal(r.devices[engine].fallback,false);
    assert.deepEqual(r.quality[engine].frames.map(d=>d.max),[0,0,0]);
    if(r.chroma)assert.deepEqual(r.quality[engine].palette,r.quality.worldGPU.palette);
    const trace=r.latency.traces[engine];
    const summary=summarize(trace,r.frames);
    assert.deepEqual(summary,trace.summary);
    for(const [key,field] of [['submit','submitMs'],['endToEnd','completeMs']]){
      const sorted=trace.control.map(f=>+f[field].toFixed(4)).sort((x,y)=>x-y);
      assert.deepEqual(sorted,r.latency.controlTimings[engine][key].ms);
    }
    results[engine]=summary;
  }
  return results;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  assert.ok(process.argv[2],'expected a report from compare-engines.mjs --latency');
  const r=JSON.parse(readFileSync(process.argv[2],'utf8'));
  console.log(JSON.stringify(auditLatency(r),null,2));
}
