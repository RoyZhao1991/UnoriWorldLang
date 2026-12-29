// Report paired medians and throughput separately. Quantiles here refer
// to batch averages, never to individual frame or invocation latency.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const load=name=>JSON.parse(readFileSync(new URL('../../../evidence/optimization-24h/spatial/'+name+'.json',import.meta.url)));
const prefix=process.argv[2]??'timing';
const [forward,reverse]=[prefix,prefix+'-reverse'].map(load);
const fmt=(x,d=3)=>x.toFixed(d);
function batch(time,count){
  const values=time.map(ms=>ms*1e6/count).sort((a,b)=>a-b);
  return [50,95,99].map(x=>values[Math.ceil(x/100*values.length)-1].toFixed(1)).join('/');
}
console.log('| Input | Delta | Old ns P50/P95/P99 | New ns P50/P95/P99 | Paired median A/B | Throughput A/B | Wins |');
console.log('| --- | --- | --- | --- | --- | --- | --- |');
for(const a of forward.cases){
  const b=reverse.cases.find(c=>c.label===a.label);
  assert.equal(b.count,a.count);
  assert.deepEqual(a.builds.map(p=>p.standardSha),b.builds.map(p=>p.standardSha));
  for(const [i,u] of a.trials.entries()){
    const v=b.trials[i];
    assert.deepEqual(u.controls,v.controls);
    assert.equal(u.stateSha,v.stateSha);
    const x=u.raw.map((row,j)=>batch(row.concat(v.raw[j]),a.count));
    const ratios=key=>[u,v].map(t=>fmt(t[key])).join(' / ');
    console.log('| '+[a.label,u.controls.churn||u.controls.spin?'step':'stable',...x,ratios('pairedMedian'),ratios('ratio'),(u.wins+v.wins)+'/32'].join(' | ')+' |');
  }
}
