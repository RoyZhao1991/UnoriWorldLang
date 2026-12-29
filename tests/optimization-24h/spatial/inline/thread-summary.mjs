import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const runs=process.argv.slice(2).map(arg=>JSON.parse(readFileSync(arg)));
const grouped=new Map();
const quantile=(xs,p)=>xs.slice().sort((x,y)=>x-y)[Math.ceil(p*xs.length)-1];
const median=xs=>{const s=xs.slice().sort((x,y)=>x-y);return (s[xs.length>>1]+s[(xs.length-1)>>1])/2;};
for(const run of runs){
  assert.deepEqual(run.compiler,runs[0].compiler);
  for(const c of run.cases)for(const t of c.trials){
    const key=JSON.stringify([c.label,t.controls]);
    const x=grouped.get(key)??{label:c.label,controls:t.controls,count:t.count,code:c.builds.map(b=>b.standardSha),raw:[[],[]],cpu:[[],[]]};
    assert.equal(x.count,t.count);
    assert.deepEqual(x.code,c.builds.map(b=>b.standardSha));
    for(const j of [0,1]){
      assert.equal(t.raw[j].length,t.cpu[j].length);
      for(const k of ['raw','cpu'])x[k][j].push(...t[k][j]);
    }
    grouped.set(key,x);
  }
}
const results=[];
const describe=a=>({median:median(a),p95:quantile(a,.95),p99:quantile(a,.99),peak:Math.max(...a)});
for(const {label,controls,count,code,raw,cpu} of grouped.values()){
  const n=raw[0].length;
  const wall=raw.map(describe),thread=cpu.map(describe);
  const tail=raw.map((samples,j)=>{
    const ids=Array.from({length:n},(_,i)=>i).sort((a,b)=>samples[b]-samples[a]);
    const size=Math.max(1,Math.ceil(.01*n));
    const highest=ids.slice(0,size);
    const excess=highest.map(i=>samples[i]-cpu[j][i]);
    return {size,wall:describe(highest.map(i=>samples[i])),cpu:describe(highest.map(i=>cpu[j][i])),
      wallMinusThread:describe(excess)};
  });
  const ratios=([a,b])=>Object.fromEntries(Object.keys(a).map(k=>[k,a[k]/b[k]]));
  const ratio={wall:ratios(wall),thread:ratios(thread)};
  results.push({label,controls,count,code,n,wall,thread,ratio,tail});
  console.error(label,controls,'wall P95 P99',ratio.wall.p95.toFixed(3),ratio.wall.p99.toFixed(3),
    'thread P95 P99',ratio.thread.p95.toFixed(3),ratio.thread.p99.toFixed(3),
    'top 1% median excess (ms)',tail.map(t=>t.wallMinusThread.median.toFixed(3)));
}
console.log(JSON.stringify(results));
