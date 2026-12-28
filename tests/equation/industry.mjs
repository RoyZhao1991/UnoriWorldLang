// Rebuild comparisons from audited external baselines. Keep frames and
// kernels in separate units. An unmeasured pairing has no numerical score.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';

const read=name=>JSON.parse(readFileSync(join(ROOT,'evidence/equation',name+'.json')));
const run=(file,...args)=>execFileSync(process.execPath,[join(ROOT,'tests',file),...args],{cwd:ROOT,encoding:'utf8'}).trim();
const orbit=JSON.parse(run('equation-orbit/report.mjs')).current;
const field=JSON.parse(run('equation/peers.mjs','--audit'));
const inverse=JSON.parse(run('equation/inverse-peers.mjs','--audit').split('\n').at(-1));
const records=['field','inverse'].map(k=>read(k+'/peers'));
const device=records[0].checks[0].device;
assert.equal(device.isFallbackAdapter,false);
for(const r of records){
  assert.deepEqual(r.header.versions,records[0].header.versions);
  for(const row of [...r.checks,...r.rows])assert.deepEqual(row.device,device);
}
const comparisons=[];
function add(scope,workload,peer,world,base,unit){
  assert.ok(['babylon','three'].includes(peer));
  for(const v of [world,base]){
    assert.ok([v.rate,...v.delayMs].every(n=>Number.isFinite(n)&&n>0));
    assert.ok(v.delayMs.length===3&&v.delayMs[0]<=v.delayMs[1]&&v.delayMs[1]<=v.delayMs[2]);
  }
  comparisons.push({scope,workload,peer,unit,world,base,throughputRatio:world.rate/base.rate,
    p95DifferenceMs:world.delayMs[1]-base.delayMs[1],p99DifferenceMs:world.delayMs[2]-base.delayMs[2]});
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
  const frame=r=>({rate:r.fps,delayMs:r.latency});
  add('frame','orbit '+w+'×'+w*9/16,'babylon',frame(world),frame(babylon),'frames/s');
}
for(const [workload,metrics] of [['field',field],['inverse',inverse.metrics]]){
  const kernel=({millionsPerSecond:rate,latencyUs:v})=>({rate,delayMs:[v.median,v.p95,v.p99].map(x=>x/1000)});
  for(const peer of ['babylon','three'])add('compute',workload,peer,kernel(metrics.world),kernel(metrics[peer]),'million targets/s');
}
console.log(JSON.stringify({device,versions:records[0].header.versions,comparisons,
  excludedSetupMs:inverse.buildMsExcluded,
  missing:['orbit vs Three.js full frame','inverse optics vs Babylon.js & Three.js full frame'],
  aggregate:null},null,2));
