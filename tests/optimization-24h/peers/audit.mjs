// Replay the original per-page audits and all individual timing samples
// against the frozen compiler. --recorded needs only the archived data.
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {base,root,exec,setup} from './snapshot.mjs';
import {analyze} from './summary.mjs';
const [mode='--audit',input,output,revision=base]=process.argv.slice(2);
assert.ok(['--pack','--audit','--recorded'].includes(mode));
const pack=mode==='--pack';
if(pack)assert.ok(input&&output,'--pack RAW_DIR TARGET.json.gz [COMMIT]');
const local=join(root,'evidence/optimization-24h/peers/49e2d12.json.gz');
const target=resolve((pack?output:input)??local);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const files=['relief/summary.json'];
for(const w of [1920,3840]){
  for(const p of ['babylon','three'])for(const t of ['quality','times','repeat'])
    files.push('orbit/'+p+'/'+t+'-'+w+'.json');
  files.push('relief/quality-resolved-'+w+'.json','native/quality-ordinal-'+w+'.json');
  for(const n of [1,2,3])files.push('relief/round-'+n+'-'+w+'.json');
}
const blob=pack?gzipSync(JSON.stringify({revision,
  files:Object.fromEntries(files.map(name=>[name,readFileSync(join(input,name),'utf8')]))}),{level:9}):readFileSync(target);
if(!pack&&target===local)assert.equal(sha(blob),'e7edab502081f46584a8f8269d9869a22214b411956e8981545779f76c7f8622');
const archive=JSON.parse(gunzipSync(blob));
if(!pack&&target===local)assert.equal(archive.revision,base);
assert.deepEqual(Object.keys(archive.files),files);
const read=name=>JSON.parse(archive.files[name+'.json']);
const report=analyze(read);
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
const matches=(a,b)=>{
  near(a.fps,b.fps);
  near(a.singleMs.p50,b.latencyMs.median);
  near(a.singleMs.p95,b.latencyMs.p95);
  near(a.singleMs.p99,b.latencyMs.p99);
  near(a.bootMs.p50,b.bootMs.median);
  assert.equal(a.liveBytes,b.liveBytes??b.logicalBytes?.liveBytes);
  const rounds=b.rounds??b.roundFps;
  assert.equal(a.rounds.length,rounds.length);
  a.rounds.forEach((r,i)=>near(r,rounds[i]));
};
const relief=read('relief/summary');
for(const {w,id,world,other} of report.pairs.filter(p=>p.scene==='relief')){
  const ref=relief.widths.find(t=>t.w===w).engines;
  matches(world,ref.world);matches(other,ref[id]);
}
if(mode!=='--recorded'){
  const dir=mkdtempSync(join(tmpdir(),'optimization-24h-audit-'));
  try{
    const cwd=setup(join(dir,'source'),archive.revision);
    for(const file of files){
      const path=join(dir,file);
      mkdirSync(dirname(path),{recursive:true});
      writeFileSync(path,archive.files[file],{flag:'wx'});
    }
    const run=(name,...a)=>exec(cwd,process.execPath,'tests/'+name+'.mjs',...a).toString();
    const orbit=JSON.parse(run('industry-orbit/current',join(dir,'orbit')));
    for(const {w,id,world,other} of report.pairs.filter(p=>p.scene==='orbit')){
      const ref=orbit.find(t=>t.width===w&&t.peer===id);
      matches(world,ref.world);matches(other,ref.other);
    }
    process.env.WL_PROFILE_CADENCE='64';
    run('relief-schedule/run','audit',join(dir,'relief'),'3','shadows,bloom,cinema,fused,telemetry');
    const native=run('mesh-relief/verify','audit',join(dir,'native'),'ordinal','1920','3840')
      .trim().split('\n').map(s=>JSON.parse(s));
    assert.equal(native.length,2);
    for(const n of report.native){
      const ref=native.find(t=>t.w===n.w);
      assert.deepEqual(ref.peerMismatch,n.peerMismatch);
      for(const id of ['three','babylon'])for(const key of ['hdr','rgba']){
        const ours=n.diffs[id][key],other=ref[id][key];
        for(const [k,v] of Object.entries(ours))assert.equal(v,other[k]);
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
}
if(pack)writeFileSync(target,blob,{flag:'wx'});
console.log(JSON.stringify({revision:archive.revision,sha256:sha(blob),rebuilt:mode!=='--recorded',...report},null,2));
