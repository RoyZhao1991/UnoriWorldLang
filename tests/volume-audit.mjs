// Replay-free checks of measured evidence. A fresh GPU run is still needed
// to test another adapter. All source builds and timings are checked here.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync,inflateSync} from 'node:zlib';
import {auditJournal} from './budget-wl-soak-audit.mjs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {compileArchive as compile} from './mirror-archive.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';

const digest=buf=>createHash('sha256').update(buf).digest('hex');
const read=name=>JSON.parse(readFileSync(join(ROOT,'evidence/volume/'+name+'.json')));
const valid=h=>assert.match(h,/^[0-9a-f]{64}$/);
const optics=read('optics');
assert.deepEqual(optics.map(t=>t.samples.length),[9,10,4,1,1,2,16,9,7,6,21,7]);
const actions=optics[0].samples;
assert.deepEqual(actions.map(a=>a.code),['Digit1','Digit2','Digit3','KeyL','ArrowLeft','ArrowRight','drag','wheel',undefined]);
assert.equal(new Set(actions.map(a=>a.hash)).size,9);
for(const s of actions){
  valid(s.hash);
  if(s.code)assert.ok(s.changed>100);
  assert.equal(s.faces,s.code==='Digit1'?96:s.code==='Digit2'?128:220);
}
function errorBounds(rows){
  for(const r of rows){
    assert.ok(r.n>0&&Number.isInteger(r.n/3));
    assert.ok(r.codes<=1&&r.max<.012&&r.displayMean<.002&&r.hdrMax<.002&&r.hdrMean<.0005);
    for(const k of ['max','mean','hdrMax','hdrMean','displayMean','codes'])assert.ok(Number.isFinite(r[k])&&r[k]>=0);
  }
  return {cases:rows.length,channels:rows.reduce((n,r)=>n+r.n,0),
    maxCodeError:Math.max(...rows.map(r=>r.codes)),maxHDRError:Math.max(...rows.map(r=>r.hdrMax))};
}
const checks=errorBounds(optics.slice(1).flatMap(t=>t.samples));
assert.equal(checks.channels,2145468);
const sample=read('inclusion'),trial=errorBounds(sample.samples);
assert.deepEqual([trial.cases,trial.channels],[29,444048]);
const draft=readFileSync(join(ROOT,'trials/inclusion/attempt1.wl'));
assert.equal(sample.sha256,digest(draft));
assert.equal(sample.bytes,draft.length);
const journal=gunzipSync(readFileSync(join(ROOT,'evidence/volume/soak.ndjson.gz'))).toString();
const live=auditJournal(journal);
assert.ok(live.partial&&!live.full&&live.frames>=884533&&live.requested===6552100);
const soak=Object.fromEntries(['program','frames','requested','periods','partial','full','wallMs','checkpoints','medianMs','p95Ms','p99Ms','maxMs','overBudget','longestWindowGapMs','resources'].map(k=>[k,live[k]]));
assert.deepEqual(soak,read('soak'));
// Break down the mixed load by half-period without assuming why a frame
// ran long. The journal was checked for sample counts and ordering above.
const intervals=journal.trimEnd().split('\n').slice(1).map((line,i)=>{
  const {windows}=JSON.parse(line);
  const us=windows.flatMap(w=>{
    const bytes=inflateSync(Buffer.from(w.us,'base64'));
    return Array.from({length:w.count},(_,k)=>bytes.readUInt32LE(4*k));
  }).sort((a,b)=>a-b);
  const q=p=>us[Math.ceil(us.length*p)-1]/1000;
  return {period:(i+1)/2,n:us.length,median:q(.5),p95:q(.95),p99:q(.99),max:q(1),over:us.filter(u=>u>16667).length};
});
assert.equal(intervals.reduce((n,d)=>n+d.n,0),soak.frames);
assert.equal(intervals.reduce((n,d)=>n+d.over,0),soak.overBudget);
assert.equal(soak.program,digest(webPage(compile(join(ROOT,'acceptance/10/10.05.wl'),{portable:true}))));
const manifests=read('exports'),release=read('release');
assert.deepEqual(release.map(r=>r.label),['凝光','临界角','嵌套玻璃']);
assert.equal(Object.keys(manifests).length,release.length*2);
for(const r of release){
  const name='WorldLang_'+r.label,source=manifests[name+'.wl'].source;
  const path=join(ROOT,source);
  const program=compile(path,{release:true,portable:true,verify:validate});
  assert.ok(program.proof.ok&&program.meta.cinema.rayMediumDepth>0);
  for(const [ext,data] of [['wl',readFileSync(path)],['html',Buffer.from(webPage(program,undefined,{specializeRays:false}))]]){
    assert.deepEqual(manifests[name+'.'+ext],{source,bytes:data.length,sha256:digest(data)});
  }
  assert.ok(r.hidden&&r.release&&r.changed>100&&r.residual===0);
  valid(r.before);valid(r.after);
  assert.notEqual(r.before,r.after);assert.equal(r.before,r.restored);
}
function stats(values){
  const a=values.toSorted((a,b)=>a-b),n=a.length;
  assert.ok(n>0&&n%2===0&&a.every(x=>Number.isFinite(x)&&x>=0));
  return {n,mean:a.reduce((s,x)=>s+x,0)/n,median:(a[n/2-1]+a[n/2])/2,
    p95:a[Math.ceil(n*.95)-1],p99:a[Math.ceil(n*.99)-1]};
}
const built=JSON.parse(execFileSync(process.execPath,['tests/mirror-partition.mjs','--volume','--build-only','--archive'],{cwd:ROOT}));
const series=[];
for(const height of [720,1080,2160]){
  const d=read('lucid-'+height);
  for(const key of ['frames','triangles','warmup','source','sourceSHA256','wasmSHA256','wasmBytes','html',
    'comparison','traversal','traversalBaseline','rayEnvironment'])assert.deepEqual(d[key],built[key]);
  assert.equal(d.sourceSHA256,manifests['WorldLang_凝光.wl'].sha256);
  assert.deepEqual([d.width,d.height,d.frames,d.triangles],[height*16/9,height,40,220]);
  assert.equal(d.comparison,'volume-area');
  assert.equal(d.concurrent,'10.05 hundred-period soak');
  assert.notEqual(d.html[0],d.html[1]);
  assert.deepEqual(d.runs.map(r=>[r.round,r.policy]),[[0,0],[0,1],[1,1],[1,0]]);
  assert.equal(d.frameHashes.length,80);
  assert.equal(new Set(d.frameHashes).size,80);
  d.frameHashes.forEach(valid);
  assert.deepEqual(d.replay,[0,1].map(policy=>({policy,hashes:d.frameHashes})));
  for(const r of d.runs){
    for(const k of ['adapter','browser','bytes','resources'])assert.deepEqual(r[k],d.runs[0][k]);
    assert.equal(r.adapter.fallback,false);
    assert.ok(r.startup.firstGeometryBuildMs>0&&r.firstFrameMs>0&&r.startup.partitions>0);
    assert.equal(r.startup.triangles,d.triangles);
    for(const batch of [1,4]){
      const z=r.results[batch];
      assert.deepEqual([z.builds,z.refits,z.partitions],[40,40,0]);
      for(const k of ['submitted','completed'])assert.equal(z[k].length,40/batch);
    }
  }
  const summary=[];
  for(const policy of [0,1])for(const batch of [1,4]){
    const runs=d.runs.filter(r=>r.policy===policy);
    const metric=k=>stats(runs.flatMap(r=>r.results[batch][k]));
    summary.push({policy,batch,completed:metric('completed'),submitted:metric('submitted')});
  }
  assert.deepEqual(d.summary,summary);
  series.push({height,frames:d.frameHashes.length,gpuBytes:d.runs[0].bytes,
    medianRatios:[0,1].map(i=>summary[i].completed.median/summary[i+2].completed.median)});
}
console.log(JSON.stringify({checks,trial,series,soakFrames:soak.frames,intervals},null,2));
