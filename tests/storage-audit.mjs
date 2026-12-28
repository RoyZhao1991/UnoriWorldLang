// Audit the two WL paths, real draws, paired latency samples and the
// continuous prefix of the ongoing run. Never restarts a GPU workload.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {compile} from './archive-optics.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay} from './util.mjs';
import {digest as sha} from './scatter-beam.mjs';
import {stats} from './beam-cost.mjs';
import {auditJournal} from './budget-wl-soak-audit.mjs';
import {silkBuild,silkPlan,summarize} from './silkfall-cost.mjs';

const read=name=>readFileSync(join(ROOT,name));
const load=name=>JSON.parse(read('evidence/storage/'+name+'.json'));
const logs=['volume/soak','frost/soak-tail','overlap/soak-tail','origin/soak-tail','scatter/soak-tail','beam/soak-tail','storage/soak-tail'];
const s=auditJournal(logs.map(n=>gunzipSync(read('evidence/'+n+'.ndjson.gz')).toString()).join(''));
assert.ok(s.partial&&!s.full&&s.requested===6552100&&s.restoreAndReplay==='pending');
assert.equal(s.program,sha(webPage(compile(join(ROOT,'acceptance/10/10.05.wl'),{portable:true}))));
assert.deepEqual([s.frames,s.periods,s.checkpoints.length],[5241680,80,161]);
assert.deepEqual([s.medianMs,s.p95Ms,s.p99Ms,s.p999Ms,s.maxMs,s.overBudget],[1.5,3.4,11.8,30.3,293.8,31292]);
assert.equal(s.resources.wasmBytes.delta,0);
assert.equal(s.resources.gpuKnownBytes.delta,0);

const releases=load('pages'),files=load('exports'),author=load('author');
assert.deepEqual(releases.map(a=>a.label),['绯织','镜中光谱','镜中游标']);
assert.equal(Object.keys(files).length,releases.length*2);
for(const [i,r] of releases.entries()){
  const prefix='WorldLang_'+r.label,source=files[prefix+'.wl'].source;
  const c=compile(join(ROOT,source),{release:true,portable:true,verify:validate});
  assert.ok(c.proof.ok&&r.hidden&&r.release&&r.offline&&r.local);
  if(i===2)assert.ok(c.meta.rayDeform.cells.length);
  else assert.ok(c.meta.rayCells.length);
  for(const [ext,b] of [['wl',read(source)],['html',Buffer.from(webPage(c))]]){
    assert.deepEqual(files[prefix+'.'+ext],{source,bytes:b.length,sha256:sha(b)});
  }
  assert.equal(r.before,r.restored);
  assert.notEqual(r.before,r.after);
  assert.ok(r.changed>100&&r.residual===0&&r.downloaded===0);
}
for(const a of author.stages){
  const path=['release','final'].includes(a.id)?author.source:'evidence/storage/'+a.id+'.wl';
  const b=read(path);
  assert.deepEqual([sha(b),b.length],[a.sha256,a.bytes]);
  // Compile each saved revision under the original module name (main).
  const entry=join(ROOT,author.source);
  const c=compile(entry,{readFile:overlay({[entry]:b.toString()}),portable:true,release:a.id==='release',verify:validate});
  assert.ok(c.proof.ok);
  assert.equal(c.wasm.length,a.wasmFileBytes);
  const page=author.evidence.find(p=>p.id===a.id);
  if(page)assert.equal(sha(webPage(c)),page.htmlSHA256);
}
assert.equal(sha(read(author.checks.test)),author.checks.sha256);
assert.ok(author.checks.error<5e-7&&author.checks.delta.pctOver16>20);
assert.ok(author.checks.decay/author.checks.released<.003);
assert.equal(author.checks.stats.downloaded,0);

assert.equal(sha(read('evidence/storage/preview.png')),author.evidence[0].captures[0].sha256);
const primary=load('primary'),poses=primary.slice(0,-1);
assert.deepEqual(poses.map(x=>x.phase),[0,2,3,4,0]);
assert.equal(poses[0].slot,poses[1].slot);
assert.notEqual(poses[1].slot,poses[2].slot);
assert.equal(poses[0].hash,poses.at(-1).hash);
for(const k of ['hash','sky','card','light'])assert.equal(new Set(poses.map(p=>JSON.stringify(p[k]))).size,4);
assert.ok(poses.every(x=>!x.uploaded&&!x.downloaded));
const replay=primary.at(-1).replay;
assert.deepEqual([replay.dispatches,replay.uploaded,replay.downloaded],[9,4,4]);

const checks=load('checks'),events=checks.flatMap(c=>c.records);
const samples=events.filter(a=>a.n>0);
const proof={frames:samples.length,channels:samples.reduce((n,r)=>n+r.n,0)};
assert.deepEqual(proof,{frames:75,channels:4821576});
for(const [key,limit] of [['hdrMax',.000843],['hdrMean',.000121],['codes',1]]){
  proof[key]=Math.max(...samples.map(r=>r[key]));
  assert.ok(proof[key]<=limit);
}
assert.equal(checks.length,11);
assert.deepEqual(events.find(e=>e.caps).caps.slice(0,2),[[0,1,2,3,4,5],10]);
const trace=events.find(e=>e.transfers);
assert.equal(new Set(trace.pairs).size,4);
assert.deepEqual(trace.transfers.map(r=>r[3]),[4,4,4,12]);

const {info}=silkBuild(),prior=load('old-compiler');
assert.equal(prior.revision,'42d3a1a');
assert.deepEqual(info.previous,prior.prior);
assert.equal(prior.errors[0].code,'E0266');
const frames=load('silk-frames');
assert.deepEqual(info,frames.info);
assert.deepEqual(frames.images.current,frames.images.previous);
assert.equal(frames.frames,113);
const hashes=new Set();
for(const [i,[step,rgba,hdr]] of frames.images.current.entries()){
  assert.equal(step,i+1);
  for(const hash of [rgba,hdr])assert.match(hash,/^[0-9a-f]{64}$/);
  hashes.add(hdr);
}
assert.equal(hashes.size,113);
const bench={},startup={},all=[];
for(const h of [720,1080,2160]){
  const reports=[1,2].map(round=>{
    const data=load('silk-'+h+'-'+round);
    assert.deepEqual(data.info,info);
    assert.deepEqual(data.config,silkPlan(h,round));
    assert.deepEqual(summarize([data]),data.summary);
    return data;
  });
  all.push(...reports);
  bench[h]=summarize(reports);
  for(const k of ['previous','current']){
    const r=bench[h][k];
    assert.equal(r.latency.n,192);
    assert.equal(r.grouped.n,24);
    assert.equal(r.overBudget,h===2160?192:0);
  }
}
for(const k of ['previous','current']){
  const runs=all.flatMap(d=>d.runs.filter(r=>r.key===k));
  startup[k]={compile:stats(all.map(d=>d.compileMs[k])),first:stats(runs.map(r=>r.groups[0].firstFrameMs))};
}
const soak=Object.fromEntries(Object.entries(s).filter(([k,v])=>typeof v!=='object'||k==='resources'));
console.log(JSON.stringify({soak,proof,frames:frames.frames,info,startup,bench},null,2));
