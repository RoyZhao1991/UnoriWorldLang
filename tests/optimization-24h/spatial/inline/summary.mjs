import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const inputs=process.argv.slice(2).map(f=>JSON.parse(readFileSync(f)));
const cold=!!inputs[0].compiler;
const versions=r=>cold?r.compiler:r.project;
const identities=v=>v.map(x=>x.hashes??x);
const keys=cold?['ready','elapsed','compile','wasm','init','tick','peakRssKiB']:['wall','optimize'];
const samples=new Map;
const stats=a=>{
  const s=a.slice().sort((x,y)=>x-y),n=a.length;
  return {median:(s[n>>1]+s[(n-1)>>1])/2,p95:s[Math.ceil(n*.95)-1],p99:s[Math.ceil(n*.99)-1]};
};
for(const run of inputs){
  assert.deepEqual(identities(versions(run)),identities(versions(inputs[0])));
  for(const entry of run.cases){
    if(!samples.has(entry.label))samples.set(entry.label,{program:entry.source,raw:[[],[]]});
    const group=samples.get(entry.label);
    assert.equal(group.program,entry.source);
    for(const j of [0,1])group.raw[j].push(...entry.raw[j]);
  }
}
const output=[];
for(const [label,{program,raw}] of samples){
  const rows=Object.fromEntries(keys.map(key=>{
    const a=raw.map(row=>row.map(s=>s[key])),ratios=a[0].map((v,i)=>v/a[1][i]);
    const total=a.map(column=>column.reduce((s,x)=>s+x,0));
    return [key,{samples:a[0].length,stats:a.map(stats),pairedMedian:stats(ratios).median,
      totalRatio:total[0]/total[1],wins:ratios.filter(x=>x>1).length}];
  }));
  output.push({label,program,rows});
  console.error(label,...keys.filter(k=>['wall','optimize','ready','peakRssKiB'].includes(k)).map(k=>{
    const t=rows[k];return k+' '+t.stats.map(s=>s.median.toFixed(1)).join('/')+' '+t.pairedMedian.toFixed(3)+' '+t.wins+'/'+t.samples;
  }));
}
console.log(JSON.stringify({versions:versions(inputs[0]),cold,rows:output}));
