// Recheck the recorded measurements without launching a GPU benchmark.
// A digest verifies equality to the recorded replay. It is not a fresh render.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const sha=p=>createHash('sha256').update(read(p)).digest('hex');
const evidence=p=>JSON.parse(read('evidence/'+p+'.json'));
const record=p=>evidence('prism/'+p);
const signature=h=>assert.match(h,/^[0-9a-f]{64}$/);
const host=record('lighting-720').runs[0];
function checkHost(r){
  assert.deepEqual(r.adapter,host.adapter);
  assert.equal(r.adapter.fallback,false);
  assert.equal(r.browser,host.browser);
  assert.ok(r.firstFrameMs>0);
}
function summary(xs){
  const a=xs.toSorted((x,y)=>x-y),n=a.length;
  assert.ok(a.every(x=>Number.isFinite(x)&&x>=0));
  return {n,mean:a.reduce((a,b)=>a+b,0)/n,median:(a[n/2-1]+a[n/2])/2,
    p95:a[Math.ceil(n*.95)-1],p99:a[Math.ceil(n*.99)-1]};
}
function verify(rows,field,target,batch,frames){
  assert.equal(rows.length,2);
  for(const k of ['submitted','completed']){
    const raw=rows.flatMap(r=>{
      const part=r[field][batch][k];
      assert.equal(part.length,frames/batch);
      return part;
    });
    assert.deepEqual(summary(raw),target[k]);
  }
}
const measurements=[];
for(const h of [720,1080]){
  const a=record('lighting-'+h),old=evidence('multiray/split-'+h);
  assert.deepEqual([a.width,a.height,a.frames,a.triangles,a.lighting],[h*16/9,h,40,7126,true]);
  assert.equal(a.sourceSHA256,sha(a.source));
  assert.equal(a.sourceSHA256,old.sourceSHA256);
  signature(a.wasmSHA256);
  assert.notEqual(a.html[0],a.html[1]);
  a.html.forEach(signature);
  assert.deepEqual(a.runs.map(r=>[r.round,r.policy]),[[0,0],[0,1],[1,1],[1,0]]);
  assert.equal(a.frameHashes.length,80);
  assert.equal(new Set(a.frameHashes).size,80);
  a.frameHashes.forEach(signature);
  assert.deepEqual(a.frameHashes,old.frameHashes);
  for(const r of a.runs){
    checkHost(r);assert.equal(r.bytes,a.runs[0].bytes);
    for(const s of [1,4]){
      const b=r.results[s];
      assert.equal(b.builds,40);assert.equal(b.refits,40);
    }
  }
  for(const batch of [1,4]){
    const stats=[0,1].map(policy=>{
      const stats=a.summary.find(s=>s.batch===batch&&s.policy===policy);
      verify(a.runs.filter(r=>r.policy===policy),'results',stats,batch,40);
      return stats.completed;
    });
    measurements.push({h,batch,medianSpeedup:stats[0].median/stats[1].median,
      meanSpeedup:stats[0].mean/stats[1].mean});
  }
}
for(const [file,mode,triangles] of [['optical','medium',6],['solstice','solstice',868]]){
  const a=record(file);
  assert.equal(a.runs.length,4);
  for(const h of [mode==='medium'?360:720,1080]){
    const rows=a.runs.filter(r=>r.height===h);
    assert.deepEqual(rows.map(r=>r.round),[0,1]);
    for(const r of rows){
      checkHost(r);
      assert.equal(r.sourceSHA256,sha(r.source));
      assert.deepEqual([r.width,r.mode,r.triangles,r.frames,r.batch],[h*16/9,mode,triangles,100,4]);
      for(const key of ['compileAndVerifyMs','wasmBytes','gpuKnownBytes'])assert.ok(r[key]>0);
      for(const k of ['wasmSHA256','htmlSHA256','imageSHA256']){
        signature(r[k]);assert.equal(r[k],rows[0][k]);
      }
      assert.ok(r.proof.std>8&&r.proof.colours>15);
    }
    for(const n of [1,4])verify(rows,'samples',a.summary.find(r=>r.height===h&&r.batch===n),n,100);
  }
}
for(const [d,f] of [[2,'1080d'],[4,'4kd']])
  assert.deepEqual(record('chroma'+d),evidence('chroma/'+f).rounds[0].builds);

const tests=record('optical-samples'),extra=record('interactions');
assert.deepEqual(tests.map(r=>r.measurements.length),[22,17,4,4,4,4,30,1,19,4,6,9]);
const samples=tests.flatMap(r=>r.measurements);
assert.equal(extra.glass.length,9);
for(const a of [...samples,...extra.glass]){
  assert.ok(a.n>0&&a.n%3===0&&a.codes<=1&&a.hdrMax<.002&&a.hdrMean<.0005);
  assert.ok(a.hdrMean>=0&&a.hdrMean<=a.hdrMax&&a.displayMean<.002);
}
const count=a=>a.reduce((n,r)=>n+r.n,0);
assert.equal(count(samples),1484400);
assert.equal(count(extra.glass),302400);
assert.equal(extra.solstice.faces,868);
signature(extra.solstice.hash);
assert.equal(extra.solstice.differences.length,4);
assert.ok(extra.solstice.differences.every(n=>n>200&&n<20000));
console.log(JSON.stringify({measurements,channels:count(samples),trialChannels:count(extra.glass),
  maxLinear:Math.max(...samples.map(r=>r.hdrMax)),meanLinear:samples.reduce((n,r)=>n+r.n*r.hdrMean,0)/count(samples),
  maxCodes:Math.max(...samples.map(r=>r.codes))},null,2));
