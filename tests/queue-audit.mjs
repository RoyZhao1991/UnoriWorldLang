// Offline replay of the six engine orders. No browser or external packages.
// Quality checks are measurements. Run --queue again to produce new pixels.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {aggregate,capture,engines,sha,root} from './engine-queue.mjs';

const read=name=>readFileSync(new URL(name,root));
const outputs=[];
for(const height of [1080,2160]){
  const archive=read('evidence/queue/'+height+'.ndjson.gz');
  const reports=gunzipSync(archive).toString().trimEnd().split('\n').map(s=>JSON.parse(s));
  assert.deepEqual(reports.map(r=>r.experiment.round),[1,2,3,4,5,6]);
  const env={...process.env};
  for(const k of ['ORDER','SAMPLES','PROFILE','INTERVALS','PRESENT','WL_INTERVAL',
    'WL_OPT','WL_PACK_STATIC','WL_VARYING','WL_TRANSIENT','WL_IDENTITY'])delete env[k];
  Object.assign(env,{DENSE:String(height/540),WL_CHROMA:'1',QUEUE_ROUND:'1'});
  const builds=JSON.parse(execFileSync(process.execPath,['tests/compare-engines.mjs',
    'node_modules','--queue','--builds'],{env,cwd:root}));
  const code={trial:sha(read('tests/engine-queue.mjs')),capture:sha(String(capture))};
  const all=aggregate(reports);
  const rounds=reports.map(r=>{
    assert.equal(r.height,height);
    assert.deepEqual(r.builds,builds);
    assert.deepEqual(r.experiment.code,code);
    assert.deepEqual([r.three,r.babylon],['0.180.0','8.30.0']);
    for(const e of engines){
      assert.equal(r.canvas[e].format,'bgra8unorm');
      assert.ok(r.setupMs[e]>0);
    }
    return aggregate([r]);
  });
  for(const e of engines){
    assert.equal(all[e].idleMs.n,288);
    for(const group of [1,4,16])for(const mode of ['draw','empty']){
      const a=all[e][mode+group];
      assert.equal(a.operations,2304);
      assert.equal(a.batchMs.n,2304/group);
      assert.equal(a.perOperationMs.p99,a.batchMs.p99/group);
    }
  }
  // The reference is the faster peer at the same resolution, statistic
  // and wait interval. Group means measure throughput only.
  const ratios=d=>Object.fromEntries([1,4,16].map(group=>[group,
    Object.fromEntries(['median','p95','p99'].map(k=>{
      const time=e=>d[e]['draw'+group].perOperationMs[k];
      return [k,Math.min(time('threeGPU'),time('babylonGPU'))/time('worldGPU')];
    }))]));
  outputs.push({height,archive:sha(archive),all,ratios:ratios(all),byRound:rounds.map(ratios)});
}
console.log(JSON.stringify(outputs,null,2));
