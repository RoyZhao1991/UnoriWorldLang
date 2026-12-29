import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const paths=process.argv.slice(2);
const runs=paths.map(p=>JSON.parse(readFileSync(p)));
const sorted=list=>list.slice().sort((a,b)=>a-b);
const med=list=>{const s=sorted(list);return (s[list.length>>1]+s[(list.length-1)>>1])/2;};
const sum=list=>list.reduce((s,x)=>s+x,0);
const q=(list,p)=>sorted(list)[Math.ceil(list.length*p)-1];
const stats=list=>({median:med(list),p95:q(list,.95),p99:q(list,.99)});
const rows=new Map();
for(const run of runs){
  for(const c of run.cases){
    for(const t of c.trials){
      const key=JSON.stringify([c.label,t.controls]);
      if(!rows.has(key))rows.set(key,{label:c.label,controls:t.controls,builds:c.builds.map(b=>({
        standardSha:b.standardSha,keyWordsWithEpochs:b.keyWordsWithEpochs,standardBytes:b.standardBytes,
        allRelationWords:b.allRelationWords,memory:b.memory,stateBytes:b.stateBytes})),count:t.count,raw:[[],[]],medians:[]});
      const row=rows.get(key);
      assert.equal(row.count,t.count);
      assert.deepEqual(row.builds.map(b=>b.standardSha),c.builds.map(b=>b.standardSha));
      for(const j of [0,1])row.raw[j].push(...t.raw[j]);
      row.medians.push(t.pairedMedian);
    }
  }
}
const out=[];
for(const r of rows.values()){
  const {raw,medians,...meta}=r;
  const ratios=raw[0].map((v,i)=>v/raw[1][i]);
  const wins=ratios.filter(v=>v>1).length;
  const ns=raw.map(row=>stats(row.map(t=>t*1e6/r.count)));
  const ratio=sum(raw[0])/sum(raw[1]),pairedMedian=med(ratios);
  const p95=ns[0].p95/ns[1].p95,p99=ns[0].p99/ns[1].p99;
  console.error(r.label,Object.values(r.controls)[0]??' ',medians.map(v=>v.toFixed(3)).join('/'),pairedMedian.toFixed(3),wins+'/'+ratios.length,'sum',ratio.toFixed(3),'p95,p99',p95.toFixed(3),p99.toFixed(3));
  out.push({...meta,samples:ratios.length,wins,ratio,medians,pairedMedian,ns});
}
console.log(JSON.stringify(out));
