import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const runs=process.argv.slice(2).map(p=>JSON.parse(readFileSync(p)));
const rows=new Map();
for(const run of runs){
  assert.deepEqual(run.hashes,runs[0].hashes);
  for(const item of run.cases){
    if(!rows.has(item.label))rows.set(item.label,{label:item.label,raw:[[],[]],medians:[]});
    const row=rows.get(item.label);
    row.medians.push(item.pairedMedian);
    for(const j of [0,1])row.raw[j].push(...item.raw[j].map(ms=>ms*1e6/item.count));
  }
}
function stats(a){
  const s=a.slice().sort((x,y)=>x-y),n=s.length;
  return {p50:(s[n>>1]+s[(n-1)>>1])/2,p95:s[Math.ceil(n*.95)-1],p99:s[Math.ceil(n*.99)-1],sum:a.reduce((x,y)=>x+y,0)};
}
const summary=[];
for(const {label,raw,medians} of rows.values()){
  const pairs=raw[0].map((x,i)=>x/raw[1][i]),ns=raw.map(stats);
  const ratios=Object.fromEntries(Object.keys(ns[0]).map(k=>[k,ns[0][k]/ns[1][k]]));
  const pairedMedian=stats(pairs).p50,wins=pairs.filter(v=>v>1).length;
  summary.push({label,medians,ns,ratios,pairedMedian,wins,n:pairs.length});
  console.error(label,medians.map(v=>v.toFixed(3)).join('/'),'median',pairedMedian.toFixed(3),wins+'/'+pairs.length,'P50 P95 P99 total',Object.values(ratios).map(v=>v.toFixed(3)).join(' '));
}
console.log(JSON.stringify(summary));
