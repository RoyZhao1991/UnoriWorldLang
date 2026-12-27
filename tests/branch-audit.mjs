// Recompute all percentiles and replay comparisons from the archived
// on-device measurements. This never invokes a renderer or a compiler.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const record=p=>JSON.parse(read('evidence/branch/'+p+'.json'));
const hash=p=>createHash('sha256').update(read(p)).digest('hex');
function measures(xs){
  const a=xs.toSorted((x,y)=>x-y),n=a.length;
  assert.ok(a.every(x=>Number.isFinite(x)&&x>=0));
  return {n,mean:a.reduce((x,y)=>x+y,0)/n,median:(a[n/2-1]+a[n/2])/2,
    p95:a[Math.ceil(.95*n)-1],p99:a[Math.ceil(.99*n)-1]};
}
const builds=record('builds');
const data=[];
for(const scene of ['solstice','periscope'])for(const height of [720,1080,2160]){
  let previous;
  for(const version of height===2160?['final']:['initial','final']){
    const row=record(version+'/'+scene+'-'+height);
    assert.equal(row.source,'examples/'+scene+'/main.wl');
    assert.equal(row.sourceSHA256,hash(row.source));
    assert.equal(row.traversalBaseline,'9b058f3');
    assert.deepEqual([row.width,row.height,row.frames,row.triangles],[height*16/9,height,40,scene==='solstice'?868:7126]);
    assert.equal(row.wasmSHA256,builds[scene][version]);
    assert.equal(row.comparison,'traversal');
    assert.equal(row.lighting,false);assert.equal(row.rayEnvironment,false);
    assert.deepEqual(row.runs.map(r=>[r.round,r.policy]),[[0,0],[0,1],[1,1],[1,0]]);
    assert.equal(row.frameHashes.length,80);
    assert.equal(new Set(row.frameHashes).size,80);
    assert.equal(row.html.length,2);assert.notEqual(row.html[0],row.html[1]);
    for(const s of [row.wasmSHA256,...row.html,...row.frameHashes])assert.match(s,/^[0-9a-f]{64}$/);
    if(previous){
      assert.equal(row.wasmBytes-previous.wasmBytes,builds[scene].byteDifference);
      assert.deepEqual(row.frameHashes,previous.frameHashes);
    }
    if(scene==='periscope'&&height!==2160){
      const old=JSON.parse(read('evidence/prism/lighting-'+height+'.json'));
      assert.deepEqual(row.frameHashes,old.frameHashes);
    }
    for(const r of row.runs){
      for(const k of ['adapter','browser','bytes','resources'])assert.deepEqual(r[k],row.runs[0][k]);
      assert.equal(r.adapter.fallback,false);
      assert.ok(r.firstFrameMs>0&&r.startup.firstGeometryBuildMs>=0);
      assert.ok(r.startup.partitions>0&&r.startup.triangles===row.triangles);
      for(const s of [1,4]){
        const b=r.results[s];
        assert.deepEqual([b.refits,b.builds,b.partitions],[40,40,0]);
        for(const field of ['completed','submitted'])assert.equal(b[field].length,40/s);
      }
    }
    const report={version,scene,height,geometry:[],latency:[],batch:[]};
    for(const policy of [0,1]){
      const runs=row.runs.filter(r=>r.policy===policy);
      report.geometry.push(measures(runs.map(r=>r.startup.firstGeometryBuildMs)).mean);
      for(const size of [1,4]){
        const r=row.summary.find(s=>s.batch===size&&s.policy===policy);
        for(const field of ['submitted','completed'])
          assert.deepEqual(measures(runs.flatMap(x=>x.results[size][field])),r[field]);
        report[size===1?'latency':'batch'].push(r.completed);
      }
    }
    data.push(report);previous=row;
  }
}
const optics=record('samples');
assert.deepEqual(optics.map(r=>r.measurements.length),[10,2,8,14,9,5,6,18,4,12]);
const samples=optics.flatMap(x=>x.measurements);
for(const x of samples){
  assert.ok(x.n>0&&x.n%3===0);
  if(x.hdrMax!==undefined){
    assert.ok(x.codes<=1&&x.hdrMax<.002&&x.hdrMean<.0005);
  }else{
    assert.ok(x.codes<=2&&x.max<.002&&x.mean<.00055);
  }
}
const channels=samples.reduce((n,s)=>n+s.n,0);
const peak=Math.max(...samples.map(x=>x.hdrMax??x.max));
const display=Math.max(...samples.map(x=>x.codes));
assert.equal(channels,2268336);
assert.equal(display,1);

const split=record('split');
assert.equal(split.length,34);
assert.equal(split.at(-1).single,true);
assert.equal(new Set(split.slice(1,-1).map(v=>[v.n1,v.n2,v.mute].join())).size,32);
for(const x of split){
  assert.equal(x.n,96*56*3);
  assert.ok(x.hdrMax<.002&&x.hdrMean<.0005&&x.codes<=1);
}
const actions=record('art'),art=record('art-cost');
assert.equal(actions.at(-1).faces,12108);
assert.match(actions.at(-1).hash,/^[a-f0-9]{64}$/);
assert.deepEqual(actions.slice(0,-1).map(a=>a.code),['Digit1','Digit2','Digit3','KeyL','ArrowLeft']);
for(const a of actions.slice(0,-1)){
  assert.ok(a.changed>100);
  assert.equal(a.faces,a.code==='Digit1'?12:12108);
}
assert.equal(art.runs.length,4);assert.equal(art.summary.length,4);
for(const height of [720,1080]){
  const runs=art.runs.filter(r=>r.height===height);
  assert.deepEqual(runs.map(r=>r.round),[0,1]);
  for(const r of runs){
    assert.equal(r.source,'examples/syzygy/main.wl');
    assert.equal(r.sourceSHA256,hash(r.source));
    assert.deepEqual([r.width,r.warmup,r.frames,r.batch,r.triangles,r.mode],[height*16/9,12,100,4,12108,'syzygy']);
    assert.equal(r.adapter.fallback,false);
    assert.ok(r.proof.std>10&&r.proof.colours>1000);
    assert.ok(r.firstFrameMs>0&&r.compileAndVerifyMs>0&&r.gpuKnownBytes>0&&r.wasmMemory>0);
    for(const k of ['adapter','browser','wasmSHA256','htmlSHA256','imageSHA256','proof','gpuKnownBytes','wasmMemory'])
      assert.deepEqual(r[k],runs[0][k]);
  }
  for(const size of [1,4]){
    const summary=art.summary.find(x=>x.height===height&&x.batch===size);
    for(const field of ['submitted','completed']){
      const xs=runs.flatMap(r=>r.samples[size][field]);
      assert.equal(xs.length,200/size);
      assert.deepEqual(measures(xs),summary[field]);
    }
  }
}
console.log(JSON.stringify({data,channels,comparisons:samples.length,peak,display,art:art.summary},null,2));
