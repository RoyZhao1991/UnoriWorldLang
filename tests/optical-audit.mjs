// Offline audit, including cross-suite checks against primary HDR/state
// digests. Do not mix numerical quality changes with equivalence benchmarks.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,copyFileSync,readFileSync,rmSync} from 'node:fs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {ROOT} from './util.mjs';

const dir=join(ROOT,'evidence/differentials');
const read=id=>JSON.parse(readFileSync(join(dir,id+'.json')));
const run=(id,...args)=>execFileSync(process.execPath,[join(ROOT,'tests',id+'.mjs'),...args],{cwd:ROOT,
  encoding:'utf8'}).trim().split('\n').map(s=>JSON.parse(s));
const [witness]=run('triptych-reference');
assert.deepEqual(witness,read('independent'));
const [recovery]=run('optical-retry-check'),cost=run('optical-retry-cost');
const jobs=run('optical-cost'),history=run('optical-history'),replay=run('optical-replay');
const [columns]=run('normal-columns'),[trial]=run('normal-trial');
const [plate]=run('focus-wave','json',join(dir,'wave.json'),'--module');
assert.equal(plate.analytic.above,0);
const releases=mkdtempSync(join(tmpdir(),'wl-modules-'));
let publicChecks,trialChecks;
try{
  run('optical-release','--build',releases);
  copyFileSync(join(dir,'release.json'),join(releases,'release.json'));
  publicChecks=run('optical-release','--audit',releases);
  const test=join(releases,'trial');
  run('optical-retry','--build',test);
  copyFileSync(join(dir,'retry-release.json'),join(test,'release.json'));
  trialChecks=run('optical-retry','--audit',test);
}finally{rmSync(releases,{recursive:true,force:true});}

const samples=new Set(),startTimes=new Set(),frames=new Map();
const release=read('release');
const env=read(jobs[0].job).runs[0].samples[0];
const timing=jobs.map(j=>{
  const {job,current:b,ratio}=j;
  const [work,before]=job.split('-'),a=j[before];
  const data=read(job),sequence=read('replay-'+work);
  assert.equal(data.w,j.w);
  assert.deepEqual(data.info.current,sequence.header.info.current);
  assert.ok(!startTimes.has(data.utc));
  startTimes.add(data.utc);
  const published=release.header.programs.find(p=>p.name===work);
  assert.deepEqual(published.deps,data.info.current.deps);
  const key=work+'-'+j.w,rows=data.shots.map(s=>s.current);
  if(frames.has(key))assert.deepEqual(frames.get(key),rows);
  else frames.set(key,rows);
  if(sequence.header.width===j.w){
    for(let i=0;i<(work==='disk'?rows.length:1);i++){
      const {peak,lit,...frame}=sequence.rows.current[i];
      assert.deepEqual(frame,rows[i]);
    }
  }
  for(const {id,samples:batch} of data.runs)for(const sample of batch){
    assert.ok(data.compileMs[id]>0&&sample.first>0);
    for(const k of ['adapter','browser'])assert.deepEqual(sample[k],env[k]);
    const encoded=JSON.stringify(sample.rows);
    assert.ok(!samples.has(encoded),'timing series reused across jobs');
    samples.add(encoded);
  }
  const equivalent=before!=='probes';
  assert.equal(equivalent,j.deltas.every(d=>!d.hdr&&!d.rgba));
  const brief=x=>({fps:x.fps,median:x.latency.median,p95:x.latency.p95,p99:x.latency.p99,
    startup:x.first,submit:x.cpu.median,gpu:x.gpu,host:x.host,wasm:x.wasm});
  return {job,equivalent,baseline:brief(a),current:brief(b),ratio,
    roundRatios:b.rounds.map((v,i)=>v/a.rounds[i]),compileMs:j.compileMs};
});
assert.equal(samples.size,16*jobs.length);
assert.equal(new Set(jobs.map(x=>x.job)).size,9);
console.log(JSON.stringify({adapter:env.adapter,browser:env.browser,history,replay,publicChecks,columns,plate,
  timing,rejected:trial.rejected,experimental:{recovery,cost,trialChecks}},null,2));
