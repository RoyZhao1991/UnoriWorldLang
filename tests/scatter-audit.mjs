// Reproduce the shader and release fingerprints, reconstruct all
// comparisons from raw rows, and check the rolling long-run journal.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {compile} from './archive-optics.mjs';
import {compileBounded} from './mirror-archive.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {auditJournal} from './budget-wl-soak-audit.mjs';
import {summarize} from './timer-audit.mjs';
import {beamPages} from './scatter-beam.mjs';
import {ROOT} from './util.mjs';

const read=name=>readFileSync(join(ROOT,name));
const sha=b=>createHash('sha256').update(b).digest('hex');
const load=name=>JSON.parse(read('evidence/scatter/'+name+'.json'));
const run=(test,...args)=>JSON.parse(execFileSync(process.execPath,['tests/'+test+'.mjs',...args],{cwd:ROOT}));

const logs=['volume/soak','frost/soak-tail','overlap/soak-tail','origin/soak-tail','scatter/soak-tail'];
const journal=logs.map(n=>gunzipSync(read('evidence/'+n+'.ndjson.gz')).toString()).join('');
const s=auditJournal(journal);
assert.ok(s.partial&&!s.full&&s.requested===6552100&&s.restoreAndReplay==='pending');
assert.equal(s.program,sha(webPage(compile(join(ROOT,'acceptance/10/10.05.wl'),{portable:true}))));
assert.deepEqual([s.frames,s.periods,s.checkpoints.length],[3276050,50,101]);
assert.deepEqual([s.medianMs,s.p95Ms,s.p99Ms,s.p999Ms,s.maxMs,s.overBudget],[1.4,3.1,13,32.9,292.5,24586]);
assert.equal(s.resources.wasmBytes.delta,0);
assert.equal(s.resources.gpuKnownBytes.delta,0);

const releases=load('release'),exports=load('exports'),authoring=load('authoring');
assert.deepEqual(releases.map(a=>a.label),['灯阙','镜中光束']);
assert.equal(Object.keys(exports).length,releases.length*2);
for(const [i,r] of releases.entries()){
  const prefix='WorldLang_'+r.label,source=exports[prefix+'.wl'].source;
  const c=compileBounded(join(ROOT,source),{release:true,portable:true,verify:validate});
  assert.ok(c.proof.ok&&r.hidden&&r.release);
  assert.equal(c.meta.cinema.rayScatterSteps,i?16:12);
  assert.match(c.meta.rayShader,/fn rayCandidates\(/);
  for(const [ext,b] of [['wl',read(source)],['html',Buffer.from(webPage(c))]]){
    assert.deepEqual(exports[prefix+'.'+ext],{source,bytes:b.length,sha256:sha(b)});
  }
  assert.equal(r.before,r.restored);
  assert.notEqual(r.before,r.after);
  assert.ok(r.changed>100&&r.residual===0);
  const a=authoring.programs[source],lines=read(source).toString().trimEnd().split('\n');
  assert.deepEqual([a.bytes,a.lines,a.nonempty],[read(source).length,lines.length,lines.filter(s=>s.trim()).length]);
}

const timers=[];
for(const h of [1080,2160]){
  const page=run('timer-capture',String(h));
  const reports=['first','second'].map(k=>load('timer/'+k+'-'+h));
  for(const r of reports)for(const key of Object.keys(page))assert.deepEqual(r[key],page[key]);
  const summary=summarize(reports);
  assert.deepEqual(summary,load('timer/summary-'+h));
  assert.equal(summary.frames,9216);
  const trace=summary.arms.find(r=>r.traced&&r.interval===64);
  const tail=trace.tail.complete_p99;
  assert.deepEqual([trace.completed,tail.n,tail.readbacks],[24,16,h===1080?0:1]);
  timers.push({height:h,frames:summary.frames,tail,paired:trace.matchedReadDeltaVsOffMs});
}

const {sources,tests,before}=load('checks');
for(const [path,hash] of Object.entries(sources)){
  // The historical driver used the then-current compiler import.
  const b=read(path);
  const original=path==='tests/scatter-beam.mjs'?b.toString().replace(
    "import {compileBounded as compile} from './mirror-archive.mjs';",
    "import {compile} from '../src/compile.mjs';"):b;
  assert.equal(sha(original),hash);
}
assert.deepEqual(tests.map(t=>t.samples.length),[1,1,12,20,5,21,1,6]);
const [[art],[beam],path,sun,convergence,table,[edge],span]=tests.map(t=>t.samples);
const rows=[...path,...sun,...convergence.slice(0,4),...table];
const channels=rows.reduce((n,r)=>n+r.n,0),maxHDR=Math.max(...rows.map(r=>r.hdrMax));
assert.deepEqual([rows.length,channels],[57,3899520]);
for(const r of rows)assert.ok(r.hdrMax>=0&&r.hdrMax<.000489&&r.codes<=1&&r.hdrMean<.000123&&r.displayMean<.000123);
assert.ok(before.overlap&&before.codes===2&&before.hdrMax>.005);
assert.ok(path[2].overlap&&path[2].hdrMax<.000244);
assert.ok(path.some(r=>r.glass===1.7&&r.scatter===false));
const {steps,continuousMeanAbs:errors}=convergence.at(-1);
assert.deepEqual(steps,[1,4,16,32]);
assert.ok(errors[0]>.04&&errors.at(-1)<.000102&&errors.slice(1).every((x,i)=>x>0&&x<errors[i]));
assert.deepEqual(table.slice(0,7).map(r=>r.used),[1,32,33,64,65,1025,4096]);
for(const key of ['rgba','hdr']){
  for(const r of table)assert.match(r[key],/^[a-f0-9]{64}$/);
  assert.equal(table[15][key],table.at(-1)[key]);
}
const {initial,paused,states}=art;
assert.equal(initial.frame,paused.frame);
assert.equal(initial.faces,42);
assert.equal(states.KeyB.faces,30);
assert.equal(states.KeyH.frame,paused.frame);
assert.equal(new Set(Object.values(states).map(s=>s.screen)).size,9);
assert.ok(states.run.state.time>paused.state.time);
for(const i of [0,1]){
  assert.ok(paused.fans[i]>states.KeyS.fans[i]+30);
  assert.ok(states.KeyB.fans[i]>paused.fans[i]+4);
}
assert.equal(edge.records.length,10);
for(const r of edge.records.slice(0,2))assert.ok(r.slice(4,7).every(x=>x>0));
for(const r of edge.records.slice(2,6))assert.deepEqual(r.slice(4,7),r.slice(8,11));
assert.deepEqual(edge.records.slice(6).map(r=>r[7]),[0,0,0,1]);
for(const [i,r] of span.entries()){
  assert.deepEqual(r.mask,i<2?[6,0x80000001,0,1]:[0,1,1,1]);
  assert.deepEqual(r.fast,r.full);
  assert.equal(r.runtimeMax,0);
  assert.equal(r.literalMax,Math.max(...r.literal.map((v,k)=>Math.abs(v-r.ordered[k]))));
  for(const values of [r.hdr,r.display]){
    assert.equal(values.length,16);
    for(let k=4;k<16;k+=4)assert.deepEqual(values.slice(k,k+4),values.slice(0,4));
  }
}
assert.deepEqual(span.map(r=>r.kind),['miss','opaque','opaque','opaque','FogGlass','Filter']);
const literalMax=Math.max(...span.map(r=>r.literalMax));
assert.ok(literalMax>0&&literalMax<4e-9);
assert.deepEqual(beam.info,beamPages().info);
for(const arm of ['fast','checked','bounded'])assert.deepEqual(beam.hashes[arm],beam.hashes.focused);
assert.notEqual(beam.hashes.uniform.hdr,beam.hashes.focused.hdr);
assert.ok(beam.uniform.n===14400&&beam.focused.n===14400&&beam.control.mean<1e-7);
assert.ok(beam.uniform.mean>99*beam.focused.mean&&beam.focused.max<.0032);

let pairs=0;
const series=[],throughput=[];
for(const h of [720,1080,2160])for(const name of ['beam','lantern']){
  const work=name==='lantern',key=name+'-'+h;
  const common=[String(h*16/9),'--check',...(work?['--lantern']:[])];
  const r=load('bounded-'+key);
  for(const variant of ['','fast','bounded']){
    const other=load((variant?variant+'-':'')+key);
    const checked=run('scatter-cost',...common,...(variant?['--'+variant]:[]));
    assert.deepEqual(checked,other.summary);
    assert.deepEqual(other.config.info.builds.focused,r.config.info.builds.focused);
    for(const row of other.runs)if(row.key!=='uniform'){
      for(const field of ['replay','bytes','adapter','browser','triangles'])assert.deepEqual(row[field],r.runs[0][field]);
    }
  }
  const {focused,bounded}=r.summary;
  assert.deepEqual([focused.complete.n,bounded.complete.n,r.config.info.steps,r.runs[0].triangles],
                   [80,80,work?12:16,work?42:16]);
  const stream=load('stream-'+key);
  assert.deepEqual(stream.config,{...r.config,batch:8});
  assert.deepEqual(run('scatter-cost',...common,'--bounded','--stream'),stream.summary);
  for(const [i,row] of stream.runs.entries()){
    for(const field of ['key','adapter','browser','bytes','triangles','replay']){
      assert.deepEqual(row[field],r.runs[i][field]);
    }
  }
  const a=stream.summary.focused,b=stream.summary.bounded;
  assert.equal(a.completePerFrame.n,10);
  assert.equal(b.completePerFrame.n,10);
  throughput.push({name,height:h,baselineFPS:a.framesPerSecond,optimizedFPS:b.framesPerSecond,
    ratio:b.framesPerSecond/a.framesPerSecond,median:b.completePerFrame.median,max:b.completePerFrame.p99});
  pairs+=r.runs[0].replay.length;
  series.push({name,height:h,baseline:focused.complete,optimized:bounded.complete,missed:bounded.missed,
    ratio:focused.complete.median/bounded.complete.median,gpuKnownBytes:r.runs[0].bytes});
}
assert.equal(pairs,27);
console.log(JSON.stringify({soakFrames:s.frames,wallMs:s.wallMs,channels,maxHDR,errors,
  literalMax,meanErrorRatio:beam.uniform.mean/beam.focused.mean,pairs,series,throughput,timers},null,2));
