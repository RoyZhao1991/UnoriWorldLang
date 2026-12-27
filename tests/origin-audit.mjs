import {checkMirrorPair} from './mirror-pair.mjs';
// Rebuild both benchmark pages, compare raw frame hashes against the
// preceding release, and recompute reported statistics without a GPU.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {compileArchive as compile} from './mirror-archive.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {auditJournal} from './budget-wl-soak-audit.mjs';
import {auditLatency} from './engine-latency.mjs';
import {ROOT,overlay} from './util.mjs';
const read=name=>readFileSync(join(ROOT,name));
const sha=a=>createHash('sha256').update(a).digest('hex');
const load=(name,dir='origin')=>JSON.parse(read('evidence/'+dir+'/'+name+'.json'));
const run=(test,...args)=>JSON.parse(execFileSync(process.execPath,['tests/'+test+'.mjs',...args],{cwd:ROOT}));

const logs=['volume/soak','frost/soak-tail','overlap/soak-tail','origin/soak-tail'];
const journal=logs.map(n=>gunzipSync(read('evidence/'+n+'.ndjson.gz')).toString()).join('');
const s=auditJournal(journal);
assert.ok(s.partial&&!s.full&&s.requested===6552100);
assert.equal(s.program,sha(webPage(compile(join(ROOT,'acceptance/10/10.05.wl'),{portable:true}))));
assert.deepEqual([s.frames,s.periods,s.checkpoints.length],[2620840,40,81]);
assert.deepEqual([s.medianMs,s.p95Ms,s.p99Ms,s.maxMs,s.overBudget],[1.4,2.9,15.8,290,24518]);
assert.equal(s.resources.wasmBytes.delta,0);
assert.equal(s.resources.gpuKnownBytes.delta,0);

const releases=load('release'),prior=load('release','overlap'),exports=load('exports');
assert.deepEqual(releases.map(a=>a.label),['环流','镜内介质','雾帘_光路加速版']);
assert.equal(Object.keys(exports).length,releases.length*2);
for(const [i,r] of releases.entries()){
  const prefix='WorldLang_'+r.label,source=exports[prefix+'.wl'].source;
  const c=compile(join(ROOT,source),{release:true,portable:true,verify:validate});
  assert.ok(c.proof.ok&&r.hidden&&r.release);
  assert.equal(!!c.report.rayUnlit,true);
  for(const [ext,b] of [['wl',read(source)],['html',Buffer.from(webPage(c))]]){
    assert.deepEqual(exports[prefix+'.'+ext],{source,bytes:b.length,sha256:sha(b)});
  }
  assert.equal(r.before,r.restored);
  assert.notEqual(r.before,r.after);
  assert.ok(r.changed>1000&&r.residual===0);
  if(i===2)for(const key of ['before','after','restored'])assert.equal(r[key],prior[0][key]);
}
const {sources,tests}=load('checks');
for(const [name,hash] of Object.entries(sources))assert.equal(sha(read(name)),hash);
assert.deepEqual(tests.map(g=>g.samples.length),[23,19,7,8,2,2,1,7]);
const groups=tests.map(t=>t.samples),values=groups.slice(0,6).flat();
const channels=values.reduce((a,b)=>a+b.n,0),maxHDR=Math.max(...values.map(r=>r.hdrMax));
assert.equal(channels,458760);
assert.ok(maxHDR>0&&maxHDR<.000489);
for(const r of values)assert.ok(r.hdrMax>=0&&r.codes<=1&&r.hdrMean<.0005&&r.displayMean<.002);
assert.ok(groups[0].some(r=>r.depth===8&&r.budget===32&&r.spare===24&&r.hdrMax>0));
assert.ok(groups[0].some(r=>r.budget===32&&r.spare===25&&r.hdrMax===0));
for(const r of groups[2])assert.equal(r.hdrMax===0,r.block);
const grazing=load('grazing-before');
assert.deepEqual(grazing.map(r=>[r.swap,r.codes]),[[false,1],[true,41]]);
assert.ok(grazing[1].hdrMax>.2);
assert.deepEqual(groups[4].map(r=>r.swap),[false,true]);
assert.ok(groups[4].every(r=>r.codes<=1&&r.hdrMax<.00049));
assert.deepEqual(groups[5].map(r=>[r.capacity,r.hdrMax===0]),[[1,true],[2,false]]);
const {initial,states}=groups[6][0];
assert.equal(initial.faces,3900);
assert.equal(Object.keys(states).length,9);
for(const r of Object.values(states))assert.notEqual(r.screen,initial.screen);
assert.equal(states.KeyH.screen,initial.frame);
assert.ok(states.run.clock>initial.clock);

const scenes=groups[7];
assert.deepEqual(scenes.map(r=>r.label),['veil','frost','prism','volumes','lucid','origin','overlap']);
let frames=0,distinct=0;
for(const r of scenes){
  const file=join(ROOT,['veil','lucid'].includes(r.label)?'examples/'+r.label+'/main.wl':'acceptance/07/mirror-'+r.label+'.wl');
  let source=readFileSync(file,'utf8');
  if(r.samples===6)source=source.replace('cinema {','cinema {rayRoughSamples:6,')
    .replace(/(boundary:true,[^}]*?)rough:0\.0/,'$1rough:0.225');
  assert.equal(sha(source),r.source);
  const c=compile(file,{portable:true,readFile:overlay({[file]:source})});
  assert.equal(sha(c.wasm),r.wasm);
  assert.deepEqual([r.width,r.height,r.samples],[640,360,c.meta.cinema.rayRoughSamples]);
  assert.equal(new Set(r.frames.map(f=>f.rgba)).size,r.distinct);
  for(const f of r.frames){
    for(const hash of [f.rgba,f.hdr])assert.match(hash,/^[0-9a-f]{64}$/);
    assert.ok(f.slabs>=1&&f.triangles>0);
  }
  frames+=r.frames.length;distinct+=r.distinct;
}
assert.deepEqual([frames,distinct],[74,62]);
const cost=run('origin-cost','--check');
const built=run('mirror-partition','--projection','--build-only','--archive');
const series=[];
for(const h of [720,1080,2160]){
  const r=load('veil-'+h),old=load('veil-'+h,'overlap');
  assert.deepEqual(r.runs.map(d=>d.slabs),[undefined,70,70,undefined]);
  series.push(checkMirrorPair(h,r,old,built));
}

const latency=[];
for(const h of [1080,2160]){
  const r=load('paired-'+h),prior=load(h===1080?'1080e':'4ke','chroma').rounds;
  assert.deepEqual([r.height,r.width,r.count,r.frames,r.three,r.babylon],[h,h*16/9,h===1080?15360:61440,120,'0.180.0','8.30.0']);
  assert.deepEqual(r.order,['worldGPU','threeGPU','babylonGPU']);
  // This historical driver predates --queue. The new driver and
  // unchanged browser payloads are rebuilt in queue-audit.mjs.
  assert.equal(r.builds.driver,'9bdbabf61d1e5a7e7340b39fce783fdd1dc75bd3ca203cbcf17f989e2a8769a7');
  assert.equal(r.latency.probe,sha(read('tests/engine-probe.mjs')));
  assert.equal(r.latency.analysis,sha(read('tests/engine-latency.mjs')));
  for(const other of prior)for(const k of ['other','worldGPU'])assert.equal(other.builds[k],r.builds[k]);
  const result=auditLatency(r);
  for(const summary of Object.values(result))assert.equal(summary.replay.metrics.gpuSpanMs.n,120);
  const {enginePairs,tail}=result.worldGPU.replay;
  assert.deepEqual(enginePairs,[17,81]);
  assert.equal(result.threeGPU.replay.overlapping.length,h===1080?68:102);
  const t=tail.p95;
  assert.deepEqual([t.frames.length,t.highWait.length,t.highSubmit.length,t.highGpu.length],
    h===1080?[7,6,2,0]:[7,7,3,0]);
  assert.deepEqual(tail.p99.frames,tail.p99.highWait);
  latency.push({height:h,tail:t,control:Object.fromEntries(r.order.map(k=>[k,result[k].control.metrics.completeMs]))});
}
console.log(JSON.stringify({soakFrames:s.frames,wallMs:s.wallMs,channels,maxHDR,frames,distinct,cost,series,latency},null,2));
