// --recorded runs entirely in memory. --deep also rebuilds frozen pages.
// Archive entries are data, never modules, commands, patches or filenames
// outside the disposable directory.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {tmpdir} from 'node:os';
import {dirname,join,resolve,sep} from 'node:path';
import {execFileSync} from 'node:child_process';
import {root} from '../peers/snapshot.mjs';
import {base} from '../spectrum/setup.mjs';
import {roles,patch,setup} from './setup.mjs';
import {stats} from './analysis.mjs';
const [mode='--recorded']=process.argv.slice(2);
assert.ok(['--recorded','--deep','--references'].includes(mode));
const sha=s=>createHash('sha256').update(s).digest('hex');
const bytes=readFileSync(join(root,'evidence/optimization-24h/spectrum-gap/gap-data.json.gz'));
assert.equal(sha(bytes),'077dc2eb20621ade0032622bce5625f84a6f1868a78fdce7cf3ebe0e1929d1d0');
const archive=JSON.parse(gunzipSync(bytes)),{files}=archive;
assert.equal(archive.base,base);assert.equal(Object.keys(files).length,306);
for(const [name,body] of Object.entries(files)){
  assert.equal(sha(body),archive.sha256[name],name);
  assert.ok(!name.startsWith('/')&&name.split('/').every(part=>/^[a-z0-9][a-z0-9_.-]*$/i.test(part)));
}
const read=k=>JSON.parse(files[k+'.json']);
const group=prefix=>Object.keys(files).filter(k=>k.startsWith(prefix+'/')&&/\/\d+.*\.json$/.test(k)).sort().map(k=>JSON.parse(files[k]));
for(const s of ['pose','writes','staged']){
  const lines=files[s+'/trans.log'].trim().split('\n').map(v=>JSON.parse(v));
  for(const row of lines.slice(0,2))assert.deepEqual(row.patches,[sha(patch(s))]);
  assert.deepEqual(lines.slice(2).map(r=>[r.kind,r.frames]),[['host',24],['wl',18]]);
}
function verifyStats(rows,expected){
  const s=stats(rows);
  for(const [i,key] of ['median','p95','p99','max'].entries())assert.ok(Math.abs(expected[i]-s[key])<.00051,key);
}
const scores=read('writes/metrics');
for(const w of [1920,3840]){
  const original=read('check-ref/quality-resolved-'+w),ref=original.engines.world;
  assert.equal(ref.frames.length,112);
  for(const path of ['','pose/','writes/','staged/']){
    const sample=read(path+'check-test/quality-resolved-'+w);
    for(const id of ['world','three','babylon']){
      const a=sample.engines[id],b=original.engines[id];
      assert.deepEqual(a.frames,ref.frames);
      for(const key of ['work','bytes','traces','device'])assert.deepEqual(a[key],b[key]);
      assert.equal(a.work.length,5);
    }
  }
  const gaps=[];
  for(const prefix of ['pose','writes']){
    const probes=group(prefix+'/data/output-'+w);
    assert.equal(probes.length,12);
    for(const key of ['ref','test']){
      const times=[];
      for(const probe of probes.filter(p=>p.header.key===key&&p.header.mode==='batch')){
        assert.deepEqual(probe.states,ref.frames.map(f=>f.state));
        assert.ok(probe.samples.every(s=>s.submitCount===1&&s.passes===5));
        for(let i=1;i<112;i++)if(i%8){
          const {stamps,samples,step}=probe;
          times.push((stamps[samples[i].query]-stamps[samples[i-1].query+step-1])/1000);
        }
      }
      assert.equal(times.length,196);
      const n=times.filter(v=>v<0).length;
      assert.equal(n,prefix==='writes'&&key==='test'?196:0);
      gaps.push([prefix,key,n]);
    }
  }
  const blocks=Array.from({length:4},(_,i)=>read('writes/joint-'+(i+1)+'-'+w));
  for(const [i,b]of blocks.entries()){
    const ids=['ref','three','test','babylon'],order=ids.slice(i).concat(ids.slice(0,i));
    assert.deepEqual(b.runs.map(r=>r.key),order.concat(order.toReversed()));
    assert.equal(b.header.w,w);assert.equal(b.header.round,i+1);
    assert.ok(Date.parse(b.utc)<Date.parse(b.end));
  }
  const fps={};
  for(const key of ['ref','test','three','babylon']){
    const id=['test','ref'].includes(key)?'world':key;
    const visits=blocks.flatMap(b=>b.runs.filter(v=>v.key===key));
    const take=n=>visits.flatMap(v=>v.blocks.filter(b=>b.batch===n).flatMap(b=>b.rows));
    const one=take(1),eight=take(8),x=scores[w][key];
    assert.equal(visits.length,8);assert.equal(one.length,384);assert.equal(eight.length,64);
    for(const visit of visits){
      let j=0;
      for(const b of visit.blocks)for(const row of b.rows){
        j+=b.batch;assert.deepEqual(row[2],ref.frames[j-1].state);
      }
      assert.equal(j,112);
    }
    verifyStats(one.map(v=>v[1]),x.ms);
    verifyStats(one.map(v=>v[0]),x.submit);
    verifyStats(one.map(v=>v[1]-v[0]),x.wait);
    verifyStats(visits.map(v=>v.boot),x.boot);
    verifyStats(visits.map(v=>v.boot+v.blocks[0].rows[0][1]),x.first);
    assert.ok(Math.abs(8000/stats(eight.map(v=>v[1])).mean-x.fps)<.00501);
    const alloc=original.engines[id].bytes;
    assert.deepEqual(x.bytes,[alloc.liveBytes,alloc.peakBytes,alloc.tileOnlyBytes]);
    fps[key]=x.fps;
  }
  const orbit=read('staged/orbit-test/quality-'+w);
  assert.deepEqual(orbit.world.frames,orbit.three.frames);
  assert.equal(orbit.world.frames.length,112);
  console.log(w,{fps,gaps,sky:orbit.world.frames.length});
}
for(const moving of [false,true]){
  const runs=['ref','test'].map(k=>read('staged/motion-1920/'+(moving?'move':'fixed')+'-'+k));
  for(const k of ['rows','traces','bytes','device'])assert.deepEqual(runs[0][k],runs[1][k]);
  assert.equal(runs[0].rows.length,112);
  const uploads=runs.map(run=>run.writes.flatMap(s=>s.writes));
  assert.deepEqual(uploads.map(l=>l.length),moving?[224,112]:[112,0]);
  assert.deepEqual(uploads.map(l=>l.reduce((a,p)=>a+p[1],0)),moving?[91392,50176]:[50176,0]);
}
const cold=['mixed-ref','mixed-test','mirror/mixed-ref','mirror/mixed-test'].map(s=>read('staged/'+s+'-1920'));
for(const [i,x]of cold.entries()){
  assert.equal(x.info.page,cold[i%2].info.page);
  assert.equal(x.frames.length,112);
  assert.deepEqual(x.frames.map(f=>f.state),cold[1].frames.map(f=>f.state));
  assert.deepEqual(x.frames.map(f=>f.hdr),cold[1].frames.map(f=>f.hdr));
  assert.deepEqual(x.frames.flatMap((f,n)=>f.rgba!==cold[1].frames[n].rgba?[n+1]:[]),i?[]:[1,2]);
}
const main=group('staged/diagnostic-main'),single=group('staged/diagnostic-smoke'),dual=group('staged/diagnostic-twin');
assert.deepEqual([main.length,single.length,dual.length],[36,1,19]);
const native=main.filter(v=>v.header.mode==='native');
const replays=native.flatMap(v=>v.delta).filter(d=>d.main.hdr.pixels);
assert.equal(replays.length,6);
for(const x of [...main,...single,...dual]){
  const {ref:a,test:b}=x.records;
  for(const v of Object.values(x.records)){
    assert.equal(v.rows.length,x.header.length);
    assert.deepEqual(v.errors,[]);
  }
  if(!a||!b)continue;
  assert.deepEqual(a.device,b.device);
  assert.deepEqual(a.traces,b.traces);
  for(const [i,row] of a.rows.entries()){
    assert.deepEqual(row.state,b.rows[i].state);
    if(x.header.probe)assert.equal(a.stages[i].stages.uniform.digest,b.stages[i].stages.uniform.digest);
    const d=x.delta.find(d=>d.frame===i+1);
    for(const k of ['hdr','rgba'])assert.equal(row[k]!==b.rows[i][k],!!d?.main[k].pixels);
  }
}
console.log('native HDR differences',replays.map(x=>[x.frame,x.main.hdr.pixels,x.main.rgba.pixels,x.main.rgba.max]));
const explicit=Array.from({length:4},()=>new Set()),hw=explicit.map(()=>new Set()),manual=explicit.map(()=>new Set());
for(const [type,n,zDiff,altDiff]of [['mixed',24,6,0],['hw',24,8,0],['alt',28,0,8]]){
  const list=dual.filter(o=>o.header.mode===type);
  assert.equal(list.length*4,n);
  const changes={z:0,alternate:0,half:0,aux:0,rgba:0};
  for(const v of list){
    const {ref:a,test:b}=v.records;
    assert.equal(v.header.length,4);
    for(let i=0;i<4;i++){
      const c=a.stages[i].stages,d=b.stages[i].stages;
      for(const k of ['z','alternate','half','aux'])changes[k]+=Number(c[k]?.digest!==d[k]?.digest);
      assert.equal(a.rows[i].hdr,b.rows[i].hdr);
      changes.rgba+=Number(a.rows[i].rgba!==b.rows[i].rgba);
      for(const m of [a,b]){
        if(type!=='mixed')explicit[i].add(m.stages[i].stages[type==='hw'?'alternate':'z'].digest);
        (type==='alt'?manual:hw)[i].add(m.rows[i].rgba);
      }
    }
    for(const e of v.delta)if(e.main.rgba.pixels){
      assert.equal(e.main.rgba.pixels,1);assert.equal(e.main.rgba.max,1);
      assert.deepEqual(e.extra.z.peaks,[0,2**-12]);
    }
  }
  assert.deepEqual(changes,{z:zDiff,alternate:altDiff,half:zDiff,aux:zDiff,rgba:zDiff});
  console.log('paired resolves',type,n,changes);
}
for(let i=0;i<4;i++){
  assert.equal(explicit[i].size,1);
  assert.equal(manual[i].size,1);
  for(const v of manual[i])assert.ok(!hw[i].has(v));
}
if(mode==='--references'){
  assert.ok(process.argv[3],'--references FRESH_STAGED_SETUP');
  const dest=resolve(process.argv[3]);
  const names=['mixed-ref-1920.json','mixed-test-1920.json','mirror/mixed-ref-1920.json','mirror/mixed-test-1920.json'];
  assert.equal(readFileSync(join(dest,'frame.patch'),'utf8'),patch('staged'));
  assert.ok(!existsSync(join(dest,'mirror'))&&names.every(k=>!existsSync(join(dest,k))));
  mkdirSync(join(dest,'mirror'));
  for(const name of names)writeFileSync(join(dest,name),files['staged/'+name],{flag:'wx'});
}
if(mode==='--deep'){
  const dir=mkdtempSync(join(tmpdir(),'wl-spectrum-gap-'));
  const options={env:{...process.env,WL_PROFILE_CADENCE:'64',GAP_ANCHOR:'',GAP_REPORT:'derived.json'},maxBuffer:4*1024*1024};
  const command=(cwd,args,env={})=>execFileSync(process.execPath,args,{...options,cwd,env:{...options.env,...env}}).toString();
  try{
    for(const role of roles)setup(role==='canvas'?dir:join(dir,role),role);
    for(const [name,body] of Object.entries(files)){
      if(!name.endsWith('.json'))continue;
      const target=resolve(dir,name);
      assert.ok(target.startsWith(dir+sep));JSON.parse(body);
      mkdirSync(dirname(target),{recursive:true});
      writeFileSync(target,body,{flag:'wx'});
    }
    for(const role of ['pose','writes','staged'])for(const w of [1920,3840]){
      const file='check-ref/quality-resolved-'+w+'.json',dest=join(dir,role,file);
      if(!existsSync(dest))writeFileSync(dest,files[file],{flag:'wx'});
    }
    command(dir,['alpha.mjs','audit']);
    command(dir,['boundaries.mjs','audit']);
    command(dir,['run.mjs','audit','panel','1920','2'],{GAP_ANCHOR:'empty'});
    command(dir,['run.mjs','audit','recheck','1920','2']);
    command(dir,['run.mjs','audit','sides','3840','2'],{GAP_REPORT:'twice.json'});
    for(const role of ['pose','writes'])for(const w of ['1920','3840']){
      command(join(dir,role),['run.mjs','audit','output',w,'2']);
    }
    assert.equal(command(dir,['proof.mjs']),files['proof.log']);
    const prior=join(dir,'writes'),candidate=join(dir,'staged');
    for(const [role,cwd,script]of [['writes',prior,'transfer-check.mjs'],['staged',candidate,'transfer.mjs']]){
      assert.equal(command(cwd,[script]),files[role+'/transfer.log']);
    }
    const last=log=>log.trim().split('\n').slice(-2).map(line=>JSON.parse(line.substring(line.indexOf(' ')+1)));
    assert.deepEqual(last(command(prior,['time.mjs','audit',prior])),last(files['writes/timed.log']));
    command(prior,['changed.mjs','audit',prior,'mixed','1920']);
    command(candidate,['time.mjs','check',candidate]);
    for(const role of ['pose','writes','staged']){
      const test=command(join(dir,role),['ref/tests/relief-pass/pose.mjs','--cpu']);
      assert.deepEqual(test.trim().split('\n'),files[role+'/trans.log'].trim().split('\n').slice(0,2));
    }
    assert.equal(command(candidate,['cpu.mjs']),files['staged/cpu.log']);
    command(candidate,['counter.mjs']);
    command(candidate,['compare-orbit.mjs']);
    command(candidate,['orbit-dynamic.mjs','audit','1920']);
    for(const suite of ['main','smoke','twin']){
      const text=command(candidate,[suite==='twin'?'twins.mjs':'localize.mjs','audit',suite]);
      console.log(suite,text.trim().split('\n').at(-1));
    }
    console.log('Rebuilt four isolated comparisons from',base);
  }finally{rmSync(dir,{recursive:true,force:true});}
}
console.log('spectrum gap audit OK',mode);
