// Rebuild both compiler variants from .wl, audit the recorded full-frame
// checks, raw samples and partial soak journal. Does not start a new GPU run.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {compile} from './archive-optics.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {priorBeam} from './mirror-archive.mjs';
import {ROOT,diagnose,mem,src} from './util.mjs';
import {digest as sha} from './scatter-beam.mjs';
import {auditJournal} from './budget-wl-soak-audit.mjs';
import {buildPair,configFor,summarize} from './beam-cost.mjs';
import {seamBuild,seamSummary} from './seam-cost.mjs';
import {tideBuild,tideSummary} from './tideglass-cost.mjs';
const read=name=>readFileSync(join(ROOT,name));
const load=name=>JSON.parse(read('evidence/beam/'+name+'.json'));

const logs=['volume/soak','frost/soak-tail','overlap/soak-tail','origin/soak-tail','scatter/soak-tail','beam/soak-tail'];
const s=auditJournal(logs.map(n=>gunzipSync(read('evidence/'+n+'.ndjson.gz')).toString()).join(''));
assert.ok(s.partial&&!s.full&&s.requested===6552100&&s.restoreAndReplay==='pending');
assert.equal(s.program,sha(webPage(compile(join(ROOT,'acceptance/10/10.05.wl'),{portable:true}))));
assert.deepEqual([s.frames,s.periods,s.checkpoints.length],[4586470,70,141]);
assert.deepEqual([s.medianMs,s.p95Ms,s.p99Ms,s.p999Ms,s.maxMs,s.overBudget],[1.5,3.4,13.1,31.2,293.8,31278]);
assert.equal(s.resources.wasmBytes.delta,0);
assert.equal(s.resources.gpuKnownBytes.delta,0);

const releases=load('release'),files=load('exports');
assert.deepEqual(releases.map(a=>a.label),['潮镜','镜中网格','灯阙_投影加速版','镜中光束_投影加速版']);
assert.equal(Object.keys(files).length,releases.length*2);
for(const [i,r] of releases.entries()){
  const prefix='WorldLang_'+r.label,source=files[prefix+'.wl'].source;
  const c=compile(join(ROOT,source),{release:true,portable:true,verify:validate});
  assert.ok(c.proof.ok&&r.hidden&&r.release);
  if(i<2)assert.ok(c.meta.rayFields.length);
  else assert.equal(c.meta.cinema.rayScatterSteps,i===2?12:16);
  for(const [ext,b] of [['wl',read(source)],['html',Buffer.from(webPage(c))]]){
    assert.deepEqual(files[prefix+'.'+ext],{source,bytes:b.length,sha256:sha(b)});
  }
  assert.equal(r.before,r.restored);
  assert.notEqual(r.before,r.after);
  assert.ok(r.changed>100&&r.residual===0);
}

const heights=[720,1080,2160],timers=[],excluded=[];
let matched=0;
for(const name of ['lantern','beam']){
  const {info}=buildPair(name);
  for(const h of heights){
    const key=name+'-'+h;
    const reports=[1,2].map(i=>{
      const r=load(key+'-'+i);
      assert.deepEqual(r.config,configFor(name,h,i,info));
      assert.deepEqual(r.summary,summarize([r]));
      return r;
    });
    if(['beam-720','lantern-1080'].includes(key)){
      const side=load('mixed/'+key+'-1');
      assert.deepEqual(side.config,reports[0].config);
      assert.deepEqual(side.summary,summarize([side]));
      assert.deepEqual(side.runs[0].shots,reports[0].runs[0].shots);
      excluded.push({key,...side.summary});
    }
    const {previous:a,current:b}=summarize(reports);
    const first=reports[0].runs[0].groups[0];
    matched+=reports[0].runs[0].shots.length;
    const ratio=({previous:x,current:y})=>[x.latency.median/y.latency.median,y.fps/x.fps];
    timers.push({key,previous:a,current:b,ratios:reports.map(r=>ratio(r.summary)),bytes:first.bytes,
      compile:reports.map(r=>r.compileMs),first:reports.flatMap(r=>r.runs.map(g=>g.groups[0].firstFrameMs))});
  }
}
assert.equal(matched,33);
const [{records:projection}]=load('projection');
const shutter='\n'+read('acceptance/07/mirror-shutter.wl').toString().trim();
for(const r of projection.slice(0,2)){
  const code=shutter.replace('rayScatterSteps:32','rayScatterSteps:'+r.steps);
  const c=compile(mem,{...src(code),portable:true,verify:validate});
  assert.ok(c.proof.ok);
  assert.deepEqual([sha(code),sha(priorBeam(c).wasm),sha(c.wasm)],[r.source,r.before,r.after]);
}
const probe=projection[2];
assert.deepEqual([probe.rays,probe.hits,probe.grazes,probe.pruned,probe.lost],[4096,3033,397,499,0]);
assert.deepEqual(projection.slice(3).map(v=>v.steps),[1,32]);
for(const r of projection.slice(3)){
  assert.deepEqual([r.frames,r.distinct],[28,25]);
  assert.equal(r.before,r.after);
  assert.ok(r.clear>r.filtered&&r.filtered>r.opaque&&r.opaque>0);
}
const profile=load('work'),work=profile['examples/lantern/main.wl'];
for(const [file,{previous:a,current:b}] of Object.entries(profile)){
  assert.deepEqual(a.beams,b.beams);
  if(file.startsWith('acceptance/'))assert.deepEqual(a,b);
  for(const v of [...Object.values(a),...Object.values(b)])assert.equal(v.mean,v.sum/(320*180));
}
assert.deepEqual([work.previous.shadowFull.sum,work.current.shadowFull.sum],[68630,3]);
assert.deepEqual([work.previous.fallback.sum,work.current.fallback.sum],[5719,0]);
const {info:edgeBuild}=seamBuild();
const seams=[180,1080,2160].map(height=>{
  const data=load('seam-'+height);
  assert.equal(data.config.height,height);
  assert.deepEqual(data.info,edgeBuild);
  assert.deepEqual(data.summary,seamSummary(data));
  return {height,...data.summary};
});
const cards=load('seam');
assert.deepEqual(cards.filter(x=>x.holes!==undefined).map(x=>x.holes),[19,0,28,0,19,0]);
assert.deepEqual(cards.filter(x=>x.n).map(x=>x.n),[172800,172800,172800]);
assert.ok(cards.filter(x=>x.n).every(x=>x.hdrMax<.00049&&x.codes<=1));
const alias=load('alias');
assert.deepEqual(alias.at(-1).transfers,[[92,4],[96,4],[0,96],[96,64]]);
assert.deepEqual(alias.slice(0,-1).map(v=>v.passes),[1,2,2,1]);
assert.ok(alias.slice(0,-1).every(v=>v.n===172800&&v.codes<=1&&v.hdrMax<.001));
const field=load('field');
assert.equal(field.length,5);
const records=field.flatMap(v=>v.records),metrics=records.filter(r=>r.n>0);
const channels=metrics.reduce((n,r)=>n+r.n,0);
const maxHDR=Math.max(...metrics.map(r=>r.hdrMax));
assert.equal(channels,1613964);
assert.equal(Math.max(...metrics.map(r=>r.codes)),1);
assert.ok(maxHDR<.001);
assert.deepEqual(records.find(r=>r.transfers).transfers,[[64,12],[156,4],[240,12]]);
assert.equal(records.reduce((n,v)=>n+(v.matchedChannels??0),0),6480);
for(const {records:rows} of field.slice(1,3)){
  const states=rows.filter(v=>v.change);
  assert.deepEqual(states.map(v=>[v.rayBuilds,v.rayRefits,v.rayVertexPasses]),
    [[1,1,1],[1,2,2],[1,2,3],[1,2,3],[1,2,3],[1,3,4],[1,4,5]]);
  for(const k of ['rgba','hdr']){
    assert.equal(states[0][k],states.at(-1)[k]);
    assert.equal(states[3][k],states[4][k]);
  }
}

const {info}=tideBuild(),tide=load('tide'),simulation=load('tide-runtime');
const {sourceMetrics:a,interaction:m,workload:w}=tide;
const good=read(a.file).toString();
const bad=good.replace('vec3(belt*mist*0.16)','belt*mist*0.16');
const initial=read('evidence/beam/tide-first.txt').toString();
assert.ok(initial.startsWith('error[E0217]')&&initial.includes(bad.split('\n')[106]));
const errors=diagnose(bad).filter(d=>d.severity==='error');
assert.equal(errors.length,1);
const [error]=errors;
assert.deepEqual([error.code,error.line,error.col,error.endLine,error.endCol],['E0217',107,12,107,26]);
const start=bad.split('\n',106).join('\n').length+error.col;
assert.equal(bad.slice(start,start+error.endCol-error.col),error.suggestion.original);
assert.equal(bad.slice(0,start)+error.suggestion.replacement+bad.slice(start+error.endCol-error.col),good);
assert.equal(a.sha256,info.source);
assert.equal(m.testHash,sha(read(m.test)));
assert.deepEqual([a.bytes,a.lines,a.nonempty],[read(a.file).length,192,189]);
assert.deepEqual([w.cells,w.fieldBytes,w.fieldIncludedInGpuKnownBytes],[40729,651664,true]);
assert.deepEqual(simulation.map(r=>r.tick),[1,2,61,181]);
for(const r of simulation){
  assert.deepEqual([r.metrics.gpuKnownBytes,r.metrics.bytes.fields,r.stats.rayTriangles,r.stats.rayBuilds],
    [w.gpuKnownBytes,w.fieldBytes,6,1]);
  assert.deepEqual(r.errors,[]);
}
assert.deepEqual(m.snapshots.map(x=>x.front),[0,1.2,2.56]);
assert.ok(m.snapshots.every(r=>Math.abs(r.sum)<.000001&&r.words===4*w.cells));
assert.equal(m.paused.frame,m.initial.frame);
assert.notEqual(m.flat,m.ring);
const tideTimers=heights.map(height=>{
  const r=load('tide-'+height);
  assert.equal(r.config.height,height);
  assert.deepEqual(r.info,info);
  assert.deepEqual(r.summary,tideSummary(r));
  return {height,compile:r.compileMs,first:r.groups.map(g=>g.firstFrameMs),bytes:r.groups[0].bytes,...r.summary};
});
console.log(JSON.stringify({soakFrames:s.frames,wallMs:s.wallMs,channels,maxHDR,matched,probe,
  timers,excluded,tideTimers,seams},null,2));
