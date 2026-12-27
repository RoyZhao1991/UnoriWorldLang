// Offline audit for paired cloud reports. These comparisons are meaningful
// on the same machine with fixed resolution, counts, clock and image content.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const inputs=process.argv.slice(2);
const [a,b]=(inputs.length?inputs:['evidence/cloud-reference.json','evidence/cloud-native.json']).map(p=>JSON.parse(readFileSync(p,'utf8')));
assert.equal(a.reference,true);assert.equal(b.reference,false);
for(const k of ['width','height','manual','clockHz','warmup','samples'])assert.equal(a[k],b[k],k);
assert.equal(a.runs.length,2);assert.equal(b.runs.length,2);
const time=(values,q)=>{
  const v=values.slice().sort((x,y)=>x-y);
  assert.ok(v.every(x=>Number.isFinite(x)&&x>0));
  return v[Math.ceil(q*v.length)-1];
};
const rows=[];
for(let i=0;i<a.runs.length;i++){
  const before=a.runs[i],after=b.runs[i];
  for(const key of ['device','count','drawn','nearestId','regionTotal','litPixels','rgbaSHA256','contactSHA256'])
    assert.deepEqual(before[key],after[key],key);
  assert.equal(after.drawn,[100000,1048576][i]);
  assert.equal(after.device.fallback,false);
  for(const r of [before,after]){
    assert.deepEqual(r.errors,[]);assert.equal(r.lastSlotMoved,true);
    for(const key of ['rgbaSHA256','contactSHA256'])assert.match(r[key],/^[a-f0-9]{64}$/);
  }
  for(const key of ['frameFenceMs','contactFrameFenceMs','pickFenceMs']){
    const v=before[key],w=after[key];
    assert.equal(v.length,w.length);
    if(key!=='pickFenceMs')assert.equal(v.length,a.samples);
    const median=time(v,.5),now=time(w,.5),p95=time(v,.95),tail=time(w,.95);
    rows.push({count:after.drawn,key,median,now,p95,tail,regression:now>median||tail>p95});
  }
}
console.table(rows);
if(process.env.STRICT_PERF==='1')assert.ok(rows.every(x=>!x.regression),'performance regression');
