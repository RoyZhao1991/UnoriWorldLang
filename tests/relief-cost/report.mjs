import assert from 'node:assert/strict';
function stats(list){
  const a=list.toSorted((x,y)=>x-y),n=a.length;
  assert.ok(n>0&&a.every(Number.isFinite));
  return {n,median:(a[(n-1)>>1]+a[n>>1])/2,p95:a[Math.ceil(.95*n)-1],p99:a[Math.ceil(.99*n)-1],max:a.at(-1)};
}
function utilization(d){
  return 1-(d.cpuEnd.idle-d.cpu.idle)/Object.entries(d.cpu).reduce((s,[k,v])=>s+d.cpuEnd[k]-v,0);
}
const rows=(runs,size)=>runs.flatMap(r=>r.blocks.filter(b=>b.batch===size).flatMap(b=>b.rows));
function rate(runs){
  const many=rows(runs,8);
  return 8000*many.length/many.reduce((n,r)=>n+r[1],0);
}
export function report(gates,blocks,repeat=false){
  const output={host:blocks[0].host,diagnostic:'shared opaque shading and explicit range resolve',widths:[]};
  for(const w of [1920,3840]){
    const group=blocks.filter(d=>d.header.w===w),engines={};
    assert.equal(group.length,3);
    for(const name of repeat?['original','base','certified','babylon','three']:['base','fused','telemetry','both','babylon','three']){
      const sets=group.map(d=>d.runs.filter(r=>r.key===name));
      const runs=sets.flat(),single=rows(runs,1),many=rows(runs,8);
      assert.equal(single.length,288);assert.equal(many.length,48);
      const {gate}=gates[w][name]??gates[w].base;
      const ref=gate.data.engines[runs[0].id],{liveBytes,peakBytes,tileOnlyBytes}=ref.bytes;
      const value=engines[name]={
        fps:rate(runs),roundFps:sets.map(rate),visits:runs.map(r=>rate([r])),
        latencyMs:stats(single.map(r=>r[1])),submitMs:stats(single.map(r=>r[0])),
        batchMs:stats(many.map(r=>r[1])),bootMs:stats(runs.map(r=>r.boot)),
        firstMs:stats(runs.map(r=>r.blocks[0].rows[0][1])),
        timerReads:runs.map(r=>r.after-r.before),
        logicalBytes:{liveBytes,peakBytes,tileOnlyBytes},passes:ref.work.length
      };
      console.log(w,name,value.fps.toFixed(2),...value.roundFps.map(n=>n.toFixed(2)),
        ...[value.latencyMs.median,value.latencyMs.p95,value.latencyMs.p99,value.submitMs.median,
           value.bootMs.median].map(n=>n.toFixed(3)),value.timerReads.join('/'));
    }
    const ratios={};
    for(const id of repeat?['original','base','three','babylon']:['base','three','babylon']){
      const peer=engines[id],wl=repeat?engines.certified:engines.both;
      ratios[id]={fps:wl.fps/peer.fps,roundFps:wl.roundFps.map((f,i)=>f/peer.roundFps[i]),
        latency:peer.latencyMs.median/wl.latencyMs.median,p95:peer.latencyMs.p95/wl.latencyMs.p95,
        p99:peer.latencyMs.p99/wl.latencyMs.p99};
    }
    output.widths.push({w,cpuUtilization:group.map(utilization),engines,ratios});
  }
  return output;
}
