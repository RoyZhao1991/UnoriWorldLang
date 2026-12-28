// Offline negative control. Rebuild the archived direction-only derivative
// in an isolated copy. No capture, benchmark or shader variant is installed.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {restoreOpticalInputs} from './optical-previous.mjs';

const [mode='--audit',...rest]=process.argv.slice(2);
assert.ok(mode==='--audit'&&!rest.length,'use node tests/normal-trial.mjs --audit');
const root=fileURLToPath(new URL('../',import.meta.url));
const dir=join(root,'evidence/differentials/intercepts'),chart=join(root,'evidence/solar-chart');
const hashes={
  'trial.patch':'2c82ad3823b47859d83933b6a00c8fe7ac393d6e356d46989a5cc706c53d030c',
  'stops.json':'a8dc6c0bbe56cb7252f8747dc1e657c8a8779f124fe73df999a5b1759b2ae540',
  'normal.json':'aba57dec101c832fb66ca2cba0a306d1210a72613dd2db7bafd86bda7fc711cd',
  'pane.json':'49b1258b1ab7c1a8ff1ec5e6347902758bf0febfe321ee552347a1ceee78c8f3',
  'transition.json':'43ac36c51a27e293966039ee069ad0b94dcab107b961b12bd45085034bb7d429',
  'slab.json':'6f6f112bed98052e1648a94587aa431fa64f88886366e2aa199215b8f7720dd6',
  'repeat/normal.json':'6de1f05ab5413f6411e5d47703afb81200fc15a8363bf2864945a415a1b39411',
  'repeat/pane.json':'85a985f881bd2d8e1a94c90783db1accae1a075ba21dcddda9b427ed14ccc6c2'
};
const raw={};
for(const [file,hash] of Object.entries(hashes)){
  const bytes=readFileSync(join(dir,file));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hash,file);
  raw[file]=file.endsWith('.json')?JSON.parse(bytes):bytes;
}

const tmp=mkdtempSync(join(tmpdir(),'wl-normal-trial-'));
function audit(script,...args){
  const out=execFileSync(process.execPath,[join(tmp,'tests',script+'.mjs'),'--audit',...args],
    {cwd:tmp,encoding:'utf8'});
  return out.trim().split('\n').map(line=>JSON.parse(line));
}
function cost(round,tasks){
  // The original checker rebuilds the source, Wasm and page digests and
  // recomputes latency, throughput and CPU statistics from ABBA/BAAB rows.
  const reports=audit('solar-chart-cost',join(dir,round),'--constant',...tasks);
  assert.deepEqual(reports.map(r=>r.task),tasks);
  for(const row of reports){
    assert.equal(row.same,['normal','pane'].includes(row.task));
    for(const id of [row.same?'standard':'previous','current']){
      assert.ok(row.compileMs[id]>0&&row[id].first.every(t=>t>0));
      assert.equal(row[id].latency.n,128);
    }
  }
  return Object.fromEntries(reports.map(row=>[row.task,row]));
}

try{
  for(const p of ['src','lib','runtime','tests','verify','acceptance/07','wl.mjs','package.json',
    'LICENSE','LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md','evidence/architecture'])
    cpSync(join(root,p),join(tmp,p),{recursive:true});
  restoreOpticalInputs(tmp);
  execFileSync('git',['apply','-'],{cwd:tmp,input:raw['trial.patch']});

  const old=join(chart,'stops.json');
  const [control]=audit('solar-chart',old,'original');
  const [trial]=audit('solar-chart',join(dir,'stops.json'),'constant');
  assert.deepEqual(trial,control);
  const original=JSON.parse(readFileSync(old)),candidate=raw['stops.json'];
  assert.deepEqual(candidate.rows,original.rows);
  for(const scene of ['edge','pole']){
    const key=scene+'current';
    assert.notEqual(candidate.header.builds[key].page,original.header.builds[key].page);
  }

  const first=cost('',['normal','pane','transition','slab']);
  const repeat=cost('repeat',['normal','pane']);
  const equivalent={};
  for(const [name,other] of [['normal','transition'],['pane','slab']]){
    const a=raw[name+'.json'],b=raw['repeat/'+name+'.json'],c=raw[other+'.json'];
    const prior=JSON.parse(readFileSync(join(chart,other+'.json')));
    assert.deepEqual(a.info,b.info);
    assert.deepEqual(a.shots,b.shots);
    assert.notEqual(a.utc,b.utc);
    assert.notDeepEqual(a.runs,b.runs);
    assert.deepEqual(a.info.standard,prior.info.current);
    assert.deepEqual(a.info.current,c.info.current);
    assert.deepEqual(c.info.previous,prior.info.previous);
    assert.deepEqual(c.shots,prior.shots);
    assert.deepEqual(a.shots.map(s=>s.current),c.shots.map(s=>s.current));
    assert.notEqual(a.info.current.page,a.info.standard.page);
    const sample=a.runs[0].samples[0];
    for(const run of [b,c])for(const key of ['adapter','browser','gpu','host','wasm'])
      assert.deepEqual(run.runs[0].samples[0][key],sample[key]);
    // The sign of the throughput change reverses. Both independent
    // recordings retain a worse P99 on the same input and same output.
    assert.ok(first[name].ratio<1&&repeat[name].ratio>1);
    equivalent[name]=[first[name],repeat[name]].map(({standard,current,ratio})=>{
      assert.ok(current.latency.p99>standard.latency.p99);
      return {ratio,baseline:standard.latency,trial:current.latency};
    });
  }
  // The older disk sampler has a different integration workload. These
  // records check provenance and capture parity only.
  console.log(JSON.stringify({states:trial.states,physical:trial.physical,equivalent,
    differentWork:['transition','slab'],rejected:['inconsistent throughput','higher P99']}));
}finally{
  rmSync(tmp,{recursive:true,force:true});
}
