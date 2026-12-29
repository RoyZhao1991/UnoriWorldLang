// Offline replay. The archive is untrusted data, never a source of code.
// Only the 28 named JSON inputs are written to the disposable directory.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {exec,root} from '../peers/snapshot.mjs';
import {setup,base,folder,patch} from './setup.mjs';
import {widths,compareResources} from './check.mjs';

const [mode='--audit']=process.argv.slice(2);
assert.ok(['--recorded','--audit'].includes(mode));
const sha=s=>createHash('sha256').update(s).digest('hex');
const bytes=readFileSync(join(root,'evidence/optimization-24h/spectrum/spectrum-1d790f2.json.gz'));
assert.equal(sha(bytes),'62cd542129e90f5b8877ad232969f5acebfc82fc50887f7b7ff95726f7ee8b49');
const archive=JSON.parse(gunzipSync(bytes)),{files}=archive;
assert.equal(archive.base,base);
for(const [name,body] of Object.entries(files))assert.equal(sha(body),archive.sha256[name],name);
assert.equal(files['clusters.patch'],patch);
const transitions=files['trans.log'].trim().split('\n').map(line=>JSON.parse(line));
assert.deepEqual(transitions.slice(2).map(r=>[r.kind,r.frames]),[['host',24],['wl',18]]);
for(const t of transitions.slice(0,2))assert.deepEqual(t.patches,[sha(patch)]);
const metrics=JSON.parse(files['metrics.json']),inputs=new Set();
function read(stem){
  const key=stem+'.json';
  inputs.add(key);
  return JSON.parse(files[key]);
}
function changes(a,b){
  assert.equal(a.frames.length,112);
  assert.deepEqual(a.frames.map(f=>f.state),b.frames.map(f=>f.state));
  return ['hdr','rgba'].map(k=>a.frames.flatMap((f,i)=>f[k]===b.frames[i][k]?[]:[i+1]));
}
function stats(values){
  const a=values.toSorted((x,y)=>x-y),n=a.length;
  assert.ok(n>0&&a.every(Number.isFinite));
  return [(a[(n-1)>>1]+a[n>>1])/2,a[Math.ceil(.95*n)-1],a[Math.ceil(.99*n)-1],a.at(-1)];
}
function samples(runs,key,w){
  assert.equal(runs.length,8);
  const batches=(rs,k)=>rs.flatMap(r=>r.blocks.filter(b=>b.batch===k).flatMap(b=>b.rows));
  const rate=rs=>{
    const rows=batches(rs,8);
    assert.equal(rows.length,rs.length*8);
    return rows.length*8000/rows.reduce((sum,row)=>sum+row[1],0);
  };
  const rows=batches(runs,1);
  assert.equal(rows.length,384);
  const result={fps:rate(runs),byRound:[0,2,4,6].map(i=>rate(runs.slice(i,i+2))),
    ms:stats(rows.map(r=>r[1])),submit:stats(rows.map(r=>r[0])),wait:stats(rows.map(r=>r[1]-r[0])),
    boot:stats(runs.map(r=>r.boot)),first:stats(runs.map(r=>r.boot+r.blocks[0].rows[0][1]))};
  // The compact human-readable report rounds fps to two and ms to three places.
  const saved=metrics[w][key];
  for(const [name,data] of Object.entries(result)){
    const tolerance=(name==='fps'||name==='byRound') ? .005001 : .000501;
    const values=[data].flat(),rounded=[saved[name]].flat();
    assert.equal(values.length,rounded.length);
    values.forEach((v,i)=>assert.ok(Math.abs(v-rounded[i])<=tolerance,name));
  }
  return result;
}
const summary=[];
for(const w of widths){
  const q={},native={},mixed={},gpu={};
  const raw=read('native3/quality-ordinal-'+w).engines;
  for(const v of ['ref','test']){
    q[v]=read('check-'+v+'/quality-resolved-'+w).engines;
    native[v]=read('native-'+v+'-'+w);
    mixed[v]=read('mixed-'+v+'-'+w);
    const probes=read('gpu-'+v+'/profile-'+v+'-'+w).engines;
    gpu[v]={};
    for(const id of ['world','three','babylon']){
      const e=q[v][id],probe=probes[id];
      assert.deepEqual(changes(q.ref.world,e),[[],[]]);
      assert.deepEqual(e.errors,[]);assert.equal(e.work.length,5);
      assert.equal(probe.stamps.length,112*5*2);
      assert.deepEqual(probe.states,e.frames.map(f=>f.state));
      assert.deepEqual([...new Set(probe.submissions)],[id==='three'?4:1]);
      // The diagnostic waits on a queue fence after each draw, unlike the
      // separate batch test. A gap here includes the callback and next draw.
      const t=probe.stamps;
      const spans=Array.from({length:112},(_,i)=>(t[10*i+9]-t[10*i])/1000);
      const gaps=Array.from({length:111},(_,i)=>(t[10*i+10]-t[10*i+9])/1000);
      gpu[v][id]={spanUs:stats(spans),fencedGapUs:stats(gaps)};
    }
    const m=mixed[v];
    const draws=m.traces.flatMap(t=>m.passes[t].filter(p=>p.depth?.[1]===2048).flatMap(p=>p.draws));
    assert.equal(draws.length,336);
  }
  compareResources(native.ref.bytes,native.test.bytes,w);
  compareResources(q.ref.world.bytes,q.test.world.bytes,w);
  compareResources(mixed.ref.bytes,mixed.test.bytes,w);
  assert.deepEqual(changes(mixed.ref,mixed.test),[[],[]]);
  const nativeAB=changes(native.ref,native.test);
  const repeated=changes(native.ref,raw.world);
  const reverse=w===1920?['ref','test'].map(v=>read('reverse-native-'+v+'-'+w)):null;
  const nativePeers={};
  for(const id of ['three','babylon']){
    const counts=changes(raw.world,raw[id]).map(list=>list.length);
    assert.deepEqual(counts,[112,112]);
    nativePeers[id]=counts;
  }
  const blocks=[1,2,3,4].map(r=>read('joint-'+r+'-'+w));
  const runs=blocks.flatMap(r=>r.runs);
  assert.equal(runs.length,32);
  const timed={};
  for(const key of ['ref','test','three','babylon']){
    const data=samples(runs.filter(r=>r.key===key),key,w);
    const {liveBytes,peakBytes,tileOnlyBytes}=((q[key]?.world)??q.ref[key]).bytes;
    assert.deepEqual([liveBytes,peakBytes,tileOnlyBytes],metrics[w][key].bytes);
    timed[key]={...data,liveBytes};
  }
  summary.push({w,nativeAB,repeated,reverseAB:reverse&&changes(...reverse),
    refVsRef:reverse&&changes(native.ref,reverse[0]),nativePeers,timed,gpu});
}
assert.equal(inputs.size,28);
if(mode==='--audit'){
  // Some hosts symlink the temporary root. Run file-URL guarded entries
  // under the same canonical paths as the ESM loader.
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'wl-spectrum-')));
  try{
    setup(dir);
    for(const key of inputs){
      const file=join(dir,key);
      mkdirSync(dirname(file),{recursive:true});
      writeFileSync(file,files[key],{flag:'wx'});
    }
    process.env.WL_PROFILE_CADENCE='64';
    const run=(file,...args)=>exec(dir,process.execPath,file,...args).toString().trim();
    const frozen=(v,name)=>join(dir,v,'tests',name+'.mjs');
    const cpu=run(frozen('ref','relief-pass/cluster-check'),'--cpu');
    assert.equal(cpu,files['cpu.log'].trim());
    for(const k of ['mixed','native','reverse'])run(join(folder,'check.mjs'),'audit',dir,k);
    const timed=run(join(folder,'time.mjs'),'audit',dir).split('\n');
    const saved=files['timed.log'].trim().split('\n');
    for(const v of ['ref','test']){
      const result=lines=>JSON.parse(lines.find(s=>s.startsWith(v+' ')).slice(v.length+1));
      assert.deepEqual(result(timed),result(saved));
      const gpu=run(frozen(v,'relief-cost/profile'),'audit',v,join(dir,'gpu-'+v),join(dir,'check-'+v));
      const spans=text=>text.trim().split('\n').filter(s=>/^\d+ /.test(s));
      assert.equal(spans(gpu).length,6);
      assert.deepEqual(spans(gpu),spans(files['stamp-'+v+'.log']));
    }
    const native=run(frozen('ref','mesh-relief/verify'),'audit',join(dir,'native3'),'ordinal');
    const byWidth=native.split('\n').map(line=>JSON.parse(line));
    assert.equal(byWidth.length,2);
    for(const row of byWidth){
      const recorded=files['native3-'+row.w+'.log'].trim().split('\n').at(-1);
      assert.deepEqual(row,JSON.parse(recorded));
      assert.equal(row.eligible,false);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
}
console.log(JSON.stringify({base,rebuilt:mode==='--audit',sha256:sha(bytes),
  independentArithmeticEligible:false,sharedDiagnostic:summary},null,2));
