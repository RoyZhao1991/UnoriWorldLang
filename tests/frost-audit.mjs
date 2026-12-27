// Recompile release and timing targets. Recompute the distributions from
// raw measurements and validate the bounds used by the GPU tests.
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {auditJournal} from './budget-wl-soak-audit.mjs';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {ROOT} from './util.mjs';
import {compileArchive as compile} from './mirror-archive.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';

const read=file=>readFileSync(join(ROOT,file));
const load=name=>JSON.parse(read('evidence/frost/'+name+'.json'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const journal=['volume/soak','frost/soak-tail'].map(name=>gunzipSync(read('evidence/'+name+'.ndjson.gz')).toString()).join('');
const soak=auditJournal(journal);
assert.ok(soak.partial&&!soak.full&&soak.requested===6552100);
assert.equal(soak.program,sha(webPage(compile(join(ROOT,'acceptance/10/10.05.wl'),{portable:true}))));
assert.deepEqual([soak.frames,soak.periods,soak.checkpoints.length],[1506983,23,47]);
assert.deepEqual([soak.medianMs,soak.p95Ms,soak.p99Ms,soak.maxMs,soak.overBudget],[1.5,3,16.5,120.7,14857]);
assert.equal(soak.resources.wasmBytes.delta,0);
assert.equal(soak.resources.gpuKnownBytes.delta,0);
const {tests,sources}=load('checks');
for(const [name,s] of Object.entries(sources)){
  const b=read(name);
  assert.equal(b.length,s.bytes);
  assert.equal(b.toString().trimEnd().split('\n').length,s.lines);
  assert.equal(sha(b),s.sha256);
  const p=compile(join(ROOT,name),{portable:true,verify:validate});
  assert.ok(p.proof.ok&&p.meta.rayMedia&&p.meta.cinema.rayRoughSamples>=2);
}
const manifests=load('exports'),screens=load('release');
assert.deepEqual(screens.map(r=>r.label),['雾帘','磨砂光路']);
assert.equal(Object.keys(manifests).length,4);
for(const r of screens){
  const prefix='WorldLang_'+r.label,source=manifests[prefix+'.wl'].source;
  const c=compile(join(ROOT,source),{release:true,portable:true,verify:validate});
  assert.ok(c.proof.ok);
  for(const [ext,data] of [['wl',read(source)],['html',Buffer.from(webPage(c,undefined,{specializeRays:false,projectRays:false}))]]){
    assert.deepEqual(manifests[prefix+'.'+ext],{source,bytes:data.length,sha256:sha(data)});
  }
  assert.ok(r.hidden&&r.release&&r.changed>100&&r.residual===0);
  assert.equal(r.before,r.restored);assert.notEqual(r.before,r.after);
}
const groups=tests.map(t=>t.samples);
assert.deepEqual(groups.map(a=>a.length),[2,2,12,1,8,21,19,1]);
const [tiles,lanes,glass,open,metal,power,trial,[art]]=groups;
assert.equal(tiles[0].frames.length,6);assert.equal(tiles[1].frames.length,9);
for(const r of tiles){
  assert.equal(r.adapter.fallback,false);
  for(const f of r.frames){
    assert.equal(f.saved,f.width*f.height*32*(r.label==='veil'?1:2));
    assert.equal(f.bytes[0]-f.bytes[1],f.saved);
  }
}
for(const r of lanes){
  assert.ok(r.max<.001&&r.mean<.0002&&r.n===9600&&r.different>r.n/10);
  assert.equal(new Set(r.hashes).size,6);
}
const linear=[...glass,...open,...metal].filter(r=>r.n);
const channels=linear.reduce((n,r)=>n+r.n,0);
assert.equal(channels,110592);
for(const r of linear){
  assert.ok(r.codes<=1&&r.hdrMax<.002&&r.hdrMean<.0005&&r.displayMean<.002&&r.max<.012);
}
const [polished,near,far]=glass.find(r=>r.blueContrast).blueContrast;
assert.ok(polished>near&&near>2*far);
for(const r of trial)assert.ok(r.max<.001);
assert.deepEqual(trial.slice(0,3).map(r=>r.action),['default','polish','reset']);
assert.equal(new Set(Object.values(art.results).map(s=>s.hash)).size,8);
assert.equal(art.results.Digit1.faces,4);
assert.equal(art.results.Digit2.r,0);
const meanBias=[];
for(const n of [2,16,64]){
  const items=power.filter(r=>r.count===n);
  assert.equal(items.length,7);
  for(const r of items){
    const err=values=>Math.max(...values.map((v,k)=>Math.abs(v-r.seen[k])));
    assert.equal(r.residual,err(r.stratified));
    assert.equal(r.bias,err(r.exact));
    assert.ok(r.residual<.001&&r.seen[0]+r.seen[2]<=1.001&&r.seen[1]===0);
    if(n===64)assert.ok(r.bias<.003);
  }
  meanBias.push(items.reduce((s,r)=>s+r.bias,0)/items.length);
}
assert.ok(meanBias[0]>meanBias[1]&&meanBias[1]>meanBias[2]);

function stats(values){
  const a=values.toSorted((a,b)=>a-b),n=a.length;
  assert.ok(n%2===0&&a.every(x=>Number.isFinite(x)&&x>=0));
  return {n,mean:a.reduce((s,x)=>s+x,0)/n,median:(a[n/2-1]+a[n/2])/2,
    p95:a[Math.ceil(n*.95)-1],p99:a[Math.ceil(n*.99)-1]};
}
const built=JSON.parse(execFileSync(process.execPath,['tests/mirror-partition.mjs','--frost','--build-only','--archive'],{cwd:ROOT}));
const series=[];
for(const h of [720,1080,2160]){
  const r=load('veil-'+h);
  for(const key of ['source','sourceSHA256','wasmSHA256','wasmBytes','html','samples','comparison','traversal'])assert.deepEqual(r[key],built[key]);
  assert.deepEqual([r.width,r.height,r.warmup,r.frames,r.samples,r.triangles],[h*16/9,h,8,40,12,144]);
  assert.equal(r.sourceSHA256,sources[r.source].sha256);
  assert.notEqual(r.html[0],r.html[1]);
  assert.equal(r.concurrent,'10.05 hundred-period soak');
  assert.deepEqual(r.runs.map(d=>[d.round,d.policy]),[[0,0],[0,1],[1,1],[1,0]]);
  assert.equal(r.frameHashes.length,80);
  assert.equal(new Set(r.frameHashes).size,80);
  assert.deepEqual(r.replay,[0,1].map(policy=>({policy,hashes:r.frameHashes})));
  const first=r.runs[0];
  for(const d of r.runs){
    for(const k of ['adapter','browser','transient','resources'])assert.deepEqual(d[k],first[k]);
    assert.equal(d.adapter.fallback,false);
    assert.equal(d.startup.triangles,144);
    assert.ok(d.startup.firstGeometryBuildMs>0&&d.firstFrameMs>0);
    assert.equal(d.borrowed,d.policy*r.width*h*32);
    assert.equal(d.bytes+d.borrowed,first.bytes);
    assert.equal(d.targets+d.borrowed,first.targets);
    for(const batch of [1,4]){
      const f=d.results[batch];
      assert.deepEqual([f.builds,f.refits,f.partitions],[40,40,0]);
      for(const key of ['completed','submitted'])assert.equal(f[key].length,40/batch);
    }
  }
  const summary=[];
  for(const policy of [0,1])for(const batch of [1,4]){
    const stat=k=>stats(r.runs.filter(d=>d.policy===policy).flatMap(d=>d.results[batch][k]));
    summary.push({policy,batch,completed:stat('completed'),submitted:stat('submitted')});
  }
  assert.deepEqual(summary,r.summary);
  series.push({height:h,verifiedFrames:r.frameHashes.length,saved:r.runs[1].borrowed,
    medianRatios:[0,1].map(i=>summary[i].completed.median/summary[i+2].completed.median)});
}
execFileSync(process.execPath,['tests/rough-cost.mjs','--check'],{cwd:ROOT});
console.log(JSON.stringify({soakFrames:soak.frames,channels,maxHDR:Math.max(...linear.map(x=>x.hdrMax)),meanBias,series},null,2));
