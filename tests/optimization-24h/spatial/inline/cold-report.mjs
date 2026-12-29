import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const report=JSON.parse(readFileSync(process.argv[2]));
const describe=a=>{
  const v=a.slice().sort((a,b)=>a-b),n=v.length;
  return {median:(v[n>>1]+v[(n-1)>>1])/2,p95:v[Math.ceil(.95*n)-1],p99:v[Math.ceil(.99*n)-1],
    peak:v.at(-1),mean:v.reduce((s,x)=>s+x,0)/n};
};
const fields={wall:r=>r.ready.wall,thread:r=>r.ready.thread,process:r=>r.ready.cpu,
  wallMinusThread:r=>r.ready.wall-r.ready.thread,total:r=>r.elapsed,
  rssMiB:r=>r.peakRssKiB/1024,compile:r=>r.compile.wall,bake:r=>r.phases.bake,assets:r=>r.phases.assets};
if(report.profile){
  for(const {name} of report.samples[0][0].stages)for(const key of ['wall','thread','cpu'])
    fields[name+'_'+key]=r=>r.stages.find(s=>s.name===name)[key];
}
const groups=report.samples.map((rows,j)=>{
  assert.equal(rows.length,report.rounds);
  const stats={};
  for(const [name,measure] of Object.entries(fields)){
    const a=report.samples[0].map(measure),b=rows.map(measure);
    const old=describe(a),now=describe(b);
    const paired=describe(a.map((x,i)=>x/b[i]));
    stats[name]={...now,pairedMedian:paired.median,wins:b.filter((x,i)=>x<a[i]).length,
      totalRatio:old.mean/now.mean,p95Ratio:old.p95/now.p95,p99Ratio:old.p99/now.p99};
  }
  const sorted=rows.map((r,i)=>({...r,index:i+1})).sort((a,b)=>b.ready.wall-a.ready.wall);
  const slowest=sorted.slice(0,3).map(r=>({
    index:r.index,ready:r.ready,threadGap:r.ready.wall-r.ready.thread,
    compile:r.compile,bake:r.phases.bake,assets:r.phases.assets,counters:r.counters,stages:r.stages}));
  const label=report.labels[j];
  console.error(label,rows.length,...['wall','thread','rssMiB'].map(k=>{
    const s=stats[k];
    return k+' '+s.median.toFixed(1)+' '+s.pairedMedian.toFixed(3)+' P95 '+s.p95Ratio.toFixed(3)+' P99 '+s.p99Ratio.toFixed(3)+' wins '+s.wins;
  }));
  return {label,stats,slowest};
});
console.log(JSON.stringify({profile:report.profile,rounds:report.rounds,groups}));
