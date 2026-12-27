// Rebuild both benchmark pages, compare raw frame hashes against the
// preceding release, and recompute reported statistics without a GPU.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {auditJournal} from './budget-wl-soak-audit.mjs';
import {ROOT} from './util.mjs';
const read=name=>readFileSync(join(ROOT,name));
const sha=a=>createHash('sha256').update(a).digest('hex');
const load=(name,dir='overlap')=>JSON.parse(read('evidence/'+dir+'/'+name+'.json'));
const run=(test,...args)=>JSON.parse(execFileSync(process.execPath,['tests/'+test+'.mjs',...args],{cwd:ROOT}));

const logs=['volume/soak','frost/soak-tail','overlap/soak-tail'];
const journal=logs.map(n=>gunzipSync(read('evidence/'+n+'.ndjson.gz')).toString()).join('');
const s=auditJournal(journal);
assert.ok(s.partial&&!s.full&&s.requested===6552100);
assert.equal(s.program,sha(webPage(compile(join(ROOT,'acceptance/10/10.05.wl'),{portable:true}))));
assert.deepEqual([s.frames,s.periods,s.checkpoints.length],[1965630,30,61]);
assert.deepEqual([s.medianMs,s.p95Ms,s.p99Ms,s.maxMs,s.overBudget],[1.4,2.9,17,290,20225]);
assert.equal(s.resources.wasmBytes.delta,0);
assert.equal(s.resources.gpuKnownBytes.delta,0);

const releases=load('release'),prior=load('release','frost'),exports=load('exports');
assert.deepEqual(releases.map(a=>a.label),['雾帘_编译优化版','磨砂光路_编译优化版','交叠玻璃']);
assert.equal(Object.keys(exports).length,releases.length*2);
for(const [i,r] of releases.entries()){
  const prefix='WorldLang_'+r.label,source=exports[prefix+'.wl'].source;
  const c=compile(join(ROOT,source),{release:true,portable:true,verify:validate});
  assert.ok(c.proof.ok&&r.hidden&&r.release);
  assert.equal(!!c.report.rayUnlit,i<2);
  for(const [ext,b] of [['wl',read(source)],['html',Buffer.from(webPage(c))]]){
    assert.deepEqual(exports[prefix+'.'+ext],{source,bytes:b.length,sha256:sha(b)});
  }
  assert.equal(r.before,r.restored);
  assert.notEqual(r.before,r.after);
  assert.ok(r.changed>1000&&r.residual===0);
  if(i<2)for(const key of ['before','after','restored'])assert.equal(r[key],prior[i][key]);
}
const {sources,tests}=load('checks');
for(const [name,hash] of Object.entries(sources))assert.equal(sha(read(name)),hash);
assert.deepEqual(tests.map(g=>g.samples.length),[7,26,16,4,1]);
const values=tests.slice(0,4).flatMap(g=>g.samples);
const channels=values.reduce((a,b)=>a+b.n,0),maxHDR=Math.max(...values.map(r=>r.hdrMax));
assert.equal(channels,374400);
assert.ok(maxHDR>0&&maxHDR<.000489);
for(const r of values)assert.ok(r.hdrMax>=0&&r.codes<=1&&r.hdrMean<.0005&&r.displayMean<.002);
assert.ok(values.some(r=>r.depth===8&&r.branches===128&&r.segments===8&&r.hdrMax>0));
assert.ok(values.some(r=>r.limit===7&&r.depth===8&&r.hdrMax===0));
assert.ok(values.some(r=>r.sun===true)&&values.some(r=>r.sun===false));
assert.deepEqual(tests[4].samples[0],{channels:17664,hiddenMax:0,changed:11232});
const cost=run('overlap-cost','--check');

const built=run('mirror-partition','--glow','--build-only');
function stats(values){
  const a=values.toSorted((x,y)=>x-y),n=a.length;
  assert.ok(n%2===0&&a.every(x=>Number.isFinite(x)&&x>=0));
  return {n,mean:a.reduce((x,y)=>x+y,0)/n,median:(a[n/2-1]+a[n/2])/2,
    p95:a[Math.ceil(n*.95)-1],p99:a[Math.ceil(n*.99)-1]};
}
const series=[];
for(const h of [720,1080,2160]){
  const r=load('veil-'+h),old=load('veil-'+h,'frost');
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
  series.push({height:h,verifiedFrames:r.frameHashes.length,misses,
    ratios:[0,1].map(i=>summary[i].completed.median/summary[i+2].completed.median)});
}
console.log(JSON.stringify({soakFrames:s.frames,channels,maxHDR,cost,series},null,2));
