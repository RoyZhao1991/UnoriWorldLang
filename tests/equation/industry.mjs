// Rebuild comparisons from audited external baselines. Keep frames and
// kernels in separate units. An unmeasured pairing has no numerical score.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {summarize} from '../triptych-frame/report.mjs';
import {ROOT} from '../util.mjs';
import {archived,replay} from './paired.mjs';

// This command reports only the original, identified capture versions.
if(!archived){
  replay(process.execPath,['tests/equation/industry.mjs']);
  process.exit(0);
}

const read=name=>JSON.parse(readFileSync(join(ROOT,'evidence/equation',name+'.json')));
const run=(file,...args)=>execFileSync(process.execPath,[join(ROOT,'tests',file),...args],{cwd:ROOT,encoding:'utf8'}).trim();
const orbit=JSON.parse(run('equation-orbit/report.mjs')).current;
const orbitThree=run('industry-orbit/run.mjs','--audit').split('\n').map(x=>JSON.parse(x));
const field=JSON.parse(run('equation/peers.mjs','--audit'));
const inverse=JSON.parse(run('equation/inverse-peers.mjs','--audit').split('\n').at(-1));
const live=JSON.parse(run('live-peers/run.mjs','--audit').split('\n').at(-1));
const records=['field','inverse'].map(k=>read(k+'/peers'));
const device=records[0].checks[0].device;
assert.equal(device.isFallbackAdapter,false);
for(const r of records){
  assert.deepEqual(r.header.versions,records[0].header.versions);
  for(const row of [...r.checks,...r.rows])assert.deepEqual(row.device,device);
}
const rebuilt=read('inverse/live-peers');
for(const row of [...rebuilt.checks,...rebuilt.rows])assert.deepEqual(row.device,device);
const triptych=summarize();
const verifiedFrames=run('triptych-frame/run.mjs','--audit').split('\n').map(line=>JSON.parse(line));
for(const row of triptych){
  const w=row.size[0],setup=read('../triptych-frame/quality-'+w).setup;
  assert.equal(verifiedFrames.find(f=>f.w===w).contract,row.contract);
  assert.equal(setup.agent,device.agent);assert.equal(setup.adapter.vendor,device.vendor);
  assert.equal(setup.adapter.architecture,device.architecture);
}
const comparisons=[];
function add(scope,workload,peer,world,base,unit,protocol){
  assert.ok(['babylon','three'].includes(peer));
  for(const v of [world,base]){
    assert.ok([v.rate,...v.delayMs].every(n=>Number.isFinite(n)&&n>0));
    assert.ok(v.delayMs.length===3&&v.delayMs[0]<=v.delayMs[1]&&v.delayMs[1]<=v.delayMs[2]);
  }
  assert.equal(base.roundRates.length,world.roundRates.length);
  const roundRatios=world.roundRates.map((x,i)=>x/base.roundRates[i]);
  assert.ok(roundRatios.every(r=>Number.isFinite(r)&&r>0));
  comparisons.push({scope,workload,peer,unit,protocol,world,base,throughputRatio:world.rate/base.rate,
    roundRatios,worldWins:roundRatios.filter(x=>x>1).length,
    p95DifferenceMs:world.delayMs[1]-base.delayMs[1],p99DifferenceMs:world.delayMs[2]-base.delayMs[2]});
}
function frames(w,peer,world,base){
  const dir=peer==='three'?'../industry-orbit/':'orbit/cadence/';
  const quality=read(dir+'quality-'+w);
  const sets=['times','repeat'].map(s=>read(dir+s+'-'+w));
  const protocol={utc:sets.map(s=>s.utc),worldCompileAndPackMs:sets.map(s=>s.compileMs),
    validated:quality.world.frames.length,distinctHDR:new Set(quality.world.frames.map(f=>f.hdr)).size,
    waits:256,batches:64,batch:8,verticalSync:false,perFramePassTrace:peer==='three'};
  function frame(id,r){
    const roundRates=[];
    for(const {runs} of sets)for(const offset of [0,4]){
      const batch=runs.slice(offset,offset+4).filter(x=>x.id===id)
        .flatMap(x=>x.samples.find(s=>s.n===8).rows);
      assert.equal(batch.length,16);
      roundRates.push(8000*batch.length/batch.reduce((sum,row)=>sum+row[1],0));
    }
    const ms=v=>Array.isArray(v)?v:[v.median,v.p95,v.p99];
    return {rate:r.fps,roundRates,delayMs:ms(r.latency),submitMs:ms(r.submit),
      readyMedianMs:r.readyMedian??r.boot.median,liveBytes:quality[id].bytes.liveBytes};
  }
  add('frame','orbit '+w+'×'+w*9/16,peer,frame('world',world),frame(peer,base),'frames/s',protocol);
}
assert.deepEqual(orbit.map(r=>r.w),[1920,3840]);
for(const {w,world,babylon} of orbit){
  for(const phase of ['times','repeat']){
    const {runs}=read('orbit/cadence/'+phase+'-'+w);
    for(const r of runs){
      for(const [k,v] of Object.entries(device))assert.equal(r.device[k],v);
      assert.equal(r.device.width,w);assert.equal(r.device.height,w*9/16);
    }
  }
  frames(w,'babylon',world,babylon);
}
// The two frame pairs are from distinct sessions. Require the same
// program and all 112 frames, but preserve each session's own denominator.
assert.deepEqual(orbitThree.map(r=>r.w),[1920,3840]);
for(const {w,world,three} of orbitThree){
  const data=read('../industry-orbit/quality-'+w);
  assert.equal(data.version,records[0].header.versions.three);
  assert.deepEqual(data.world.frames,read('orbit/cadence/quality-'+w).world.frames);
  for(const phase of ['times','repeat']){
    const {header,runs}=read('../industry-orbit/'+phase+'-'+w);
    assert.equal(header.info.world,read('orbit/cadence/'+phase+'-'+w).header.info.world);
    for(const r of runs)for(const [k,v] of Object.entries(device))assert.equal(r.device[k],v);
  }
  frames(w,'three',world,three);
}
for(const [workload,metrics,record] of [['field',field,records[0]],['inverse',inverse.metrics,records[1]],['inverse with rebuild',live.result,rebuilt]]){
  const {settings,orders}=record.header;
  const protocol={utc:record.utc,settings,orders,includesRebuild:record===rebuilt,...(record===rebuilt?{workers:metrics.world.workers,hostTransferBytes:metrics.world.hostTransferBytes}:{})};
  const kernel=({millionsPerSecond,millionTargetsPerSecond,latencyUs:v,buildUs,visits,startupMs,liveBytes,peakBytes,submitUs})=>({
    roundRates:visits,startupMedianMs:startupMs.median,liveBytes,peakBytes,submitMedianMs:submitUs.median/1000,
    rate:millionsPerSecond??millionTargetsPerSecond,delayMs:[v.median,v.p95,v.p99].map(x=>x/1000),
    waits:v.n,...(buildUs?{buildMedianMs:buildUs.median/1000,buildP95Ms:buildUs.p95/1000,buildP99Ms:buildUs.p99/1000}:{})});
  for(const peer of ['babylon','three'])add('compute',workload,peer,kernel(metrics.world),kernel(metrics[peer]),'million targets/s',protocol);
}
console.log(JSON.stringify({device,versions:records[0].header.versions,comparisons,triptych,
  prebuiltInverseExcludedSetupMs:inverse.buildMsExcluded,liveCaution:live.caution,
  missing:['inverse optics vs Babylon.js & Three.js full frame'],
  notes:['Triptych guided frames and the mathematical Cobalt-only receiver differ in scope. Neither is an external frame measurement.',
    'Compare only paired engines at fixed resolution and work. A round win count is descriptive.',
    'Frame startup includes navigation and warmup. Scripts and packing differ. Compute startup uses the adapter start.',
    'Explicit GPU allocations only. No JS heap, driver or total device memory measurement.',
    'Same inverse shader and common table builder. Does not compare inverse solving to tracing.'],
  aggregate:null},null,2));
