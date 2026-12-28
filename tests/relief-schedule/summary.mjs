import assert from 'node:assert/strict';

function stats(samples){
  const values=samples.toSorted((a,b)=>a-b);
  const n=values.length;
  assert.ok(n>0&&values.every(Number.isFinite));
  return {n,median:(values[(n-1)>>1]+values[n>>1])/2,
    p95:values[Math.ceil(n*.95)-1],p99:values[Math.ceil(n*.99)-1],max:values.at(-1)};
}
const rows=(list,batch)=>list.flatMap(r=>r.blocks.filter(b=>b.batch===batch).flatMap(b=>b.rows));
const rate=list=>{
  const values=rows(list,8);
  return 8000*values.length/values.reduce((n,row)=>n+row[1],0);
};
function utilization(data){
  const times=Object.entries(data.cpu).map(([k,t])=>data.cpuEnd[k]-t);
  return 1-(data.cpuEnd.idle-data.cpu.idle)/times.reduce((s,v)=>s+v,0);
}
export function summary(gates,archive){
  const output={variant:'shared lighting with explicit distance resolve, diagnostic only',host:archive[0].host,
    compileAndEmitMs:stats(archive.map(v=>v.compileAndEmitMs)),widths:[]};
  for(const [w,{gate,header}] of gates){
    const rounds=archive.filter(d=>d.header.w===w);
    const engines={};
    for(const [id,ref] of Object.entries(gate.data.engines)){
      const group=rounds.map(d=>d.runs.filter(r=>r.id===id));
      const all=group.flat();
      const single=rows(all,1),batch=rows(all,8);
      assert.equal(single.length,48*rounds.length*2);assert.equal(batch.length,8*rounds.length*2);
      const {liveBytes,tileOnlyBytes,peakBytes}=ref.bytes;
      engines[id]={
        fps:rate(all),roundFps:group.map(rate),visitFps:all.map(r=>rate([r])),
        latencyMs:stats(single.map(r=>r[1])),submitMs:stats(single.map(r=>r[0])),
        batchMs:stats(batch.map(r=>r[1])),bootMs:stats(all.map(r=>r.boot)),
        firstInputMs:stats(all.map(r=>r.blocks[0].rows[0][1])),
        bootAndFirstInputMs:stats(all.map(r=>r.boot+r.blocks[0].rows[0][1])),
        logicalBytes:{liveBytes,peakBytes,tileOnlyBytes},passes:ref.work.length,
        timerSamples:all.map(r=>r.after-r.before)
      };
    }
    const ratios={};
    for(const id of ['babylon','three']){
      const peer=engines[id],wl=engines.world;
      ratios[id]={fps:wl.fps/peer.fps,roundFps:wl.roundFps.map((fps,i)=>fps/peer.roundFps[i]),
        latency:peer.latencyMs.median/wl.latencyMs.median,p95:peer.latencyMs.p95/wl.latencyMs.p95,
        p99:peer.latencyMs.p99/wl.latencyMs.p99};
    }
    output.widths.push({w,frames:header.frames,rounds:rounds.length,cpuUtilization:rounds.map(utilization),
      engines,ratios});
  }
  return output;
}
