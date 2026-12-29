import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const inputs=process.argv.slice(2).map(path=>JSON.parse(readFileSync(path)));
const stats=values=>{
  const s=values.slice().sort((a,b)=>a-b),n=s.length;
  return {n,median:(s[n>>1]+s[(n-1)>>1])/2,p95:s[Math.ceil(.95*n)-1],p99:s[Math.ceil(.99*n)-1],
    mean:s.reduce((a,b)=>a+b,0)/n};
};
function compare(samples){
  assert.equal(samples[0].length,samples[1].length);
  const [a,b]=samples;
  const ratios=a.map((x,i)=>x/b[i]);
  const [old,next]=samples.map(stats);
  return {samples:a.length,old,next,pairedMedian:stats(ratios).median,p95:old.p95/next.p95,p99:old.p99/next.p99,
    total:old.mean/next.mean,wins:ratios.filter(x=>x>1).length,ties:ratios.filter(x=>x===1).length};
}
const result=[];
if(inputs[0].plans){
  assert.equal(inputs.length,1);
  const {diagnostic,plans,raw}=inputs[0];assert.equal(diagnostic,false);
  for(const [index,name] of plans.entries())if(index){
    const profile={};
    for(const key of ['compile','ready','peakRssKiB','bake','assets','optimize']){
      const samples=[raw[0],raw[index]].map(s=>s.map(x=>x[key]??x.phases[key]));
      profile[key]=compare(samples);
    }
    result.push({name:name[0],profile});
    console.error(name[0],...Object.entries(profile).map(([k,v])=>k+' '+v.pairedMedian.toFixed(3)+' '+v.wins+'/'+v.samples));
  }
}else{
  const map=new Map();
  for(const input of inputs){
    assert.deepEqual(input.hash,inputs[0].hash);
    for(const {label,count,raw,sha} of input.cases){
      const row=map.get(label)??{samples:[[],[]],sha};map.set(label,row);
      assert.equal(row.sha,sha);
      for(const j of [0,1])row.samples[j].push(...raw[j].map(t=>t/count));
    }
  }
  for(const [label,{samples,sha}] of map){
    const data=compare(samples);
    result.push({label,sha,...data});
    console.error(label,'median ratio',data.pairedMedian.toFixed(3),data.wins+'/'+data.samples,
      'P95 P99',data.p95.toFixed(3),data.p99.toFixed(3));
  }
}
console.log(JSON.stringify(result));
