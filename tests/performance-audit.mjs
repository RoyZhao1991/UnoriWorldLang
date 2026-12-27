// Offline cross-check of the recorded series. This recomputes the tables
// from individual timings. It cannot recover images from their summaries.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>JSON.parse(readFileSync(new URL('../evidence/'+name+'.json',import.meta.url)));
const engines=['babylonGPU','threeGPU','worldGPU'];
const qs=['median','p95','p99'];
function distribution(samples,n){
  assert.equal(samples.length,n);
  assert.ok(samples.every(x=>Number.isFinite(x)&&x>=0));
  const sorted=samples.slice().sort((a,b)=>a-b);
  return {n,median:(sorted[(n-1)>>1]+sorted[n>>1])/2,
    p95:sorted[Math.ceil(.95*n)-1],p99:sorted[Math.ceil(.99*n)-1]};
}
function chroma(name,scale){
  const d=read('chroma/'+name),{rounds}=d;
  const count=3840*scale*scale;
  assert.ok(d.exactRGB&&d.chroma);
  assert.equal(rounds.length,6);
  assert.equal(new Set(rounds.map(r=>r.order.join())).size,6);
  const first=rounds[0];
  for(const r of rounds){
    assert.deepEqual(r.order.slice().sort(),engines);
    for(const k of ['browser','gpu','three','babylon','palette','grid','eye'])
      assert.deepEqual(r[k],first[k],k);
    assert.ok(r.chroma&&r.comparable&&r.varyingDirect&&!r.identityDirect&&!r.transientDepth);
    if(/[cde]$/.test(name)){
      assert.deepEqual(r.builds,first.builds);
      for(const key of ['driver','worldGPU','other'])assert.match(r.builds[key],/^[a-f0-9]{64}$/);
    }
    assert.deepEqual([r.width,r.height,r.count,r.frames],[960*scale,540*scale,count,120]);
    assert.deepEqual([r.worldGPUStatistics.draws,r.worldGPUStatistics.triangles],[1,12*count]);
    assert.equal(r.buildStats.worldGPU.staticUploadBytes,count*8);
    for(const e of engines){
      assert.deepEqual(r.devices[e],r.devices.worldGPU);
      assert.equal(r.devices[e].fallback,false);
      assert.equal(r.canvas[e].width,r.width);assert.equal(r.canvas[e].height,r.height);
      const q=r.quality[e];
      assert.equal(q.frames.length,3);
      assert.ok(q.frames.every(f=>f.max===0)&&q.change.pctOver16>5);
      assert.deepEqual(q.palette,r.quality.worldGPU.palette);
      assert.deepEqual(q.palette.map(f=>f.t),[.123,1.9,3.87]);
      for(const [i,f] of q.palette.entries()){
        assert.deepEqual(f.bins,Array(4).fill(count/4));
        if(i)assert.ok(f.changed===count&&f.maskChangePct>5);
      }
    }
  }
  const lead={};
  for(const m of ['endToEnd','batched','submit']){
    const rows=engines.map(e=>{
      const row=distribution(rounds.flatMap(r=>r.timings[e][m].ms),m==='batched'?120:720);
      row.median=+row.median.toFixed(5);
      assert.deepEqual(row,d.results[e][m]);
      return row;
    });
    lead[m]=Object.fromEntries(qs.map(q=>[q,+(Math.min(rows[0][q],rows[1][q])/rows[2][q]).toFixed(4)]));
  }
  assert.deepEqual(lead,d.speedupVsFastestPeer.vertex);
  return lead;
}
function motion(name){
  const d=read(name);
  assert.deepEqual([d.frames,d.width,d.height,d.triangles,d.objects],[60,640,360,2642,6]);
  assert.equal(new Set(d.frameHashes).size,d.frames);
  assert.deepEqual(d.runs.map(r=>r.reuse),[false,true,true,false]);
  assert.deepEqual(d.repartition.cases.map(c=>c.refits),[[0,0,0,0],[1,1,0,1]]);
  assert.deepEqual(d.repartition.cases[0].hashes,d.repartition.cases[1].hashes);
  for(const r of d.runs){
    assert.deepEqual(r.adapter,d.runs[0].adapter);
    assert.equal(r.adapter.fallback,false);
    assert.deepEqual(r.images.map(i=>i.step),d.probes);
    for(const i of r.images)assert.equal(i.sha256,d.frameHashes[i.step]);
    assert.equal(r.resources.gpuKnownBytes,d.runs[0].resources.gpuKnownBytes);
    assert.equal(r.resources.triangles,d.triangles);
  }
  const speed={};
  for(const batch of [1,4]){
    for(const reuse of [false,true])for(const key of ['completed','submitted']){
      const values=d.runs.filter(r=>r.reuse===reuse).flatMap(r=>r.results[batch][key]);
      const row=distribution(values,120/batch),given=(reuse?d.optimized:d.reference)[batch][key];
      for(const k of ['n',...qs])assert.equal(row[k],given[k]);
    }
    speed[batch]=d.reference[batch].completed.median/d.optimized[batch].completed.median;
  }
  return {frameHashes:d.frameHashes,html:d.htmlSHA256,wasm:d.wasmSHA256,speed};
}
const files=['secondary-motion','secondary-motion-repeat','secondary-motion-current','secondary-motion-current-repeat'];
const trials=files.map(motion);
for(const [i,d] of trials.entries()){
  assert.deepEqual(d.frameHashes,trials[0].frameHashes);
  assert.equal(d.wasm,trials[0].wasm);
  assert.equal(d.html,trials[i&~1].html);
}
const rejected=read('chroma/1080-reference-rejected');
assert.ok(!rejected.comparable&&!rejected.varyingDirect);
for(const e of engines.slice(0,2))assert.ok(rejected.quality[e].frames.some(f=>f.max>0));
const series=Object.fromEntries(['1080a','1080b','1080c','1080d','1080e','4ka','4kb','4kc','4kd','4ke'].map(n=>[n,chroma(n,n.startsWith('4')?4:2)]));
console.log(JSON.stringify({series,withinWorldLang:trials.map(d=>d.speed)},null,2));
