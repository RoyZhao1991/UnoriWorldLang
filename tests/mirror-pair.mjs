import assert from 'node:assert/strict';

function stats(values){
  const a=values.toSorted((x,y)=>x-y),n=a.length;
  assert.ok(n%2===0&&a.every(x=>Number.isFinite(x)&&x>=0));
  return {n,mean:a.reduce((x,y)=>x+y,0)/n,median:(a[n/2-1]+a[n/2])/2,
    p95:a[Math.ceil(n*.95)-1],p99:a[Math.ceil(n*.99)-1]};
}

// Both sides share a Wasm, geometry, allocations, sample policy and replay.
// The baseline page and state hashes must match the previous experiment.
export function checkMirrorPair(h,r,old,built){
  for(const k of ['source','sourceSHA256','wasmSHA256','wasmBytes','html','samples','comparison','traversal'])
    assert.deepEqual(r[k],built[k]);
  assert.deepEqual([r.width,r.height,r.warmup,r.frames,r.samples,r.triangles],[h*16/9,h,8,40,12,144]);
  assert.equal(r.concurrent,'10.05 hundred-period soak');
  assert.equal(r.wasmSHA256,old.wasmSHA256);
  assert.equal(r.html[0],old.html[1]);
  assert.notEqual(r.html[0],r.html[1]);
  assert.deepEqual(r.frameHashes,old.frameHashes);
  assert.equal(new Set(r.frameHashes).size,80);
  assert.deepEqual(r.replay,[0,1].map(policy=>({policy,hashes:r.frameHashes})));
  assert.deepEqual(r.runs.map(d=>[d.round,d.policy]),[[0,0],[0,1],[1,1],[1,0]]);
  const first=r.runs[0];
  for(const d of r.runs){
    for(const k of ['adapter','browser','resources','bytes','targets','transient','borrowed'])assert.deepEqual(d[k],first[k]);
    assert.ok(d.firstFrameMs>0&&d.startup.firstGeometryBuildMs>0);
    assert.equal(d.adapter.fallback,false);
    assert.equal(d.borrowed,r.width*h*32);
    assert.equal(d.startup.triangles,r.triangles);
    for(const batch of [1,4]){
      const f=d.results[batch];
      assert.deepEqual([f.builds,f.refits,f.partitions],[40,40,0]);
      for(const k of ['completed','submitted'])assert.equal(f[k].length,40/batch);
    }
  }
  const summary=[];
  for(const policy of [0,1])for(const batch of [1,4]){
    const stat=k=>stats(r.runs.filter(d=>d.policy===policy).flatMap(d=>d.results[batch][k]));
    summary.push({policy,batch,completed:stat('completed'),submitted:stat('submitted')});
  }
  assert.deepEqual(summary,r.summary);
  const misses=r.runs.filter(d=>d.policy===1).flatMap(d=>d.results[1].completed).filter(ms=>ms>1000/60).length;
  return {height:h,verifiedFrames:r.frameHashes.length,misses,
    ratios:[0,1].map(i=>summary[i].completed.median/summary[i+2].completed.median)};
}
