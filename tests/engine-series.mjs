// A balanced Latin square makes every implementation appear in every slot
// and follow each other implementation once. Only pool comparable captures.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {cpus} from 'node:os';
import assert from 'node:assert/strict';
const chroma=process.env.WL_CHROMA==='1';
const scale=Number(process.env.DENSE??(chroma?2:1));
if(chroma)assert.ok(scale===2||scale===4,'WL_CHROMA requires DENSE=2 or 4');
const dense=scale>1;
const engines=dense?['worldGPU','threeGPU','babylonGPU']:['world','three','babylon','worldGPU','threeGPU','babylonGPU'];
// For three entries use all six permutations, balancing order and neighbours.
const orders=dense?[[0,1,2],[1,2,0],[2,0,1],[2,1,0],[0,2,1],[1,0,2]]:
  engines.map((_,r)=>[0,1,5,2,4,3].map(n=>(n+r)%6));
const rounds=[];
const path=fileURLToPath(new URL('compare-engines.mjs',import.meta.url));
for(const [r,ids] of orders.entries()){
  const order=ids.map(i=>engines[i]);
  const data=execFileSync(process.execPath,[path,...process.argv.slice(2)],{
    stdio:['ignore','pipe','inherit'],env:{...process.env,ORDER:order.join(',')}});
  const round=JSON.parse(data);
  assert.equal(round.comparable,true);
  if(chroma){
    assert.equal(round.chroma,true);
    assert.deepEqual([round.width,round.height,round.count],[960*scale,540*scale,3840*scale*scale]);
    if(r)assert.deepEqual(round.palette,rounds[0].palette);
    for(const key of engines)assert.deepEqual(round.quality[key].palette,round.quality.worldGPU.palette);
  }
  assert.equal(round.gpu.fallback,false);
  for(const key of ['builds','gpu','browser','three','babylon','width','height','count','frames'])
    if(r)assert.deepEqual(round[key],rounds[0][key],key);
  for(const key of engines) {
    assert.ok(round.quality[key].frames.every(d=>d.max===0));
    assert.ok(round.quality[key].change.pctOver16>5);
  }
  rounds.push(round);
}
function summary(values){
  const a=values.sort((a,b)=>a-b),n=a.length;
  const median=(a[(n-1)>>1]+a[n>>1])/2;
  return {n,median:+median.toFixed(5),p95:a[Math.ceil(.95*n)-1],p99:a[Math.ceil(.99*n)-1]};
}
const results={};
for(const name of engines){
  results[name]=Object.fromEntries(['endToEnd','submit','batched'].map(k=>[k,summary(rounds.flatMap(r=>r.timings[name][k].ms))]));
}
const lead={};
for(const suffix of dense?['GPU']:['','GPU']){
  const row=results['world'+suffix];
  lead[suffix?'vertex':'cpu']={};
  for(const key of ['endToEnd','batched','submit']){
    const best=q=>Math.min(...['three','babylon'].map(x=>results[x+suffix][key][q]));
    lead[suffix?'vertex':'cpu'][key]=Object.fromEntries(['median','p95','p99'].map(q=>[q,+(best(q)/row[key][q]).toFixed(4)]));
  }
}
const report={cpu:cpus()[0].model,units:'ms',exactRGB:true,results,
  speedupVsFastestPeer:lead,rounds};
if(chroma)report.chroma=true;
console.log(JSON.stringify(report,null,2));
// Optional acceptance threshold applies independently to both latency and
// throughput, median and tail, and both execution paths. Never mask failures.
if(process.env.MIN_SPEEDUP){
  const min=Number(process.env.MIN_SPEEDUP);
  assert.ok(Number.isFinite(min)&&min>0);
  for(const path of Object.values(lead))for(const key of ['batched','endToEnd'])
    for(const ratio of Object.values(path[key]))assert.ok(ratio>=min,'missed speed target '+min);
}
