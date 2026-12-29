// The archive is data only. Replay uses the committed harness and frozen
// compiler trees, never code extracted from evidence or prebuilt pages.
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setup,patch} from './setup.mjs';
import {base,root,exec} from '../snapshot.mjs';
const folder=fileURLToPath(new URL('./',import.meta.url));
const local=join(root,'evidence/optimization-24h/peers/receiver.json.gz');
const [mode='--audit',source,out]=process.argv.slice(2);
assert.ok(['--audit','--pack','--recorded'].includes(mode));
const packing=mode==='--pack';
if(packing)assert.ok(source&&out);
const sha=s=>createHash('sha256').update(s).digest('hex');
const files=['bounds.log'];
for(const w of [1920,3840]){
  for(const v of ['ref','test'])files.push('moving-'+v+'-'+w+'.json','mixed-'+v+'-'+w+'.json','native-'+v+'-'+w+'.json','check-'+v+'/quality-resolved-'+w+'.json');
  for(let n=1;n<=4;n++)files.push('joint-'+n+'-'+w+'.json');
}
const digest=sha(readFileSync(patch));
const dest=resolve((packing?out:source)??local);
const bytes=packing?gzipSync(JSON.stringify({base,digest,
  files:Object.fromEntries(files.map(k=>[k,readFileSync(join(source,k),'utf8')]))
}),{level:9}):readFileSync(dest);
if(!packing&&dest===local)assert.equal(sha(bytes),'87339edee049a1904bbc7cb53bb6c7e2fa669887a0aa5fc52753924085c37a79');
const archive=JSON.parse(gunzipSync(bytes));
assert.equal(archive.base,base);assert.equal(archive.digest,digest);
assert.deepEqual(Object.keys(archive.files),files);
const read=k=>JSON.parse(archive.files[k+'.json']);
const table=[];
for(const w of [1920,3840]){
  const a=read('native-ref-'+w),b=read('native-test-'+w);
  const mismatch=k=>b.frames.flatMap((f,i)=>JSON.stringify(f[k])===JSON.stringify(a.frames[i][k])?[]:[i+1]);
  assert.deepEqual(mismatch('state'),[]);
  for(const run of [a,b]){
    assert.equal(run.frames.length,112);assert.deepEqual(run.errors,[]);
  }
  assert.equal(a.bytes.liveBytes-b.bytes.liveBytes,50331636);
  console.log('native',w,'HDR',mismatch('hdr'),'display',mismatch('rgba'));
  for(const mode of ['moving','mixed']){
    const source=read(mode+'-ref-'+w),candidate=read(mode+'-test-'+w);
    assert.deepEqual(source.frames,candidate.frames);
    assert.equal(source.frames.length,112);
    assert.equal(source.bytes.liveBytes-candidate.bytes.liveBytes,mode==='moving'?50331636:0);
    const count=run=>run.traces.flatMap(key=>run.passes[key].filter(p=>p.depth?.[1]===2048).flatMap(p=>p.draws)).length;
    assert.deepEqual([count(source),count(candidate)],[336,mode==='mixed'?336:0]);
    console.log(mode,w,'matched 112 frames, shadow draws',count(source),count(candidate));
  }
  const blocks=[1,2,3,4].map(n=>read('joint-'+n+'-'+w));
  const rates=runs=>{
    const batch=runs.flatMap(r=>r.blocks.filter(b=>b.batch===8).flatMap(b=>b.rows));
    assert.equal(batch.length,8*runs.length);
    return 8000*batch.length/batch.reduce((sum,r)=>sum+r[1],0);
  };
  const ref=read('check-ref/quality-resolved-'+w).engines;
  const test=read('check-test/quality-resolved-'+w).engines;
  for(const v of [ref,test])for(const engine of Object.values(v)){
    assert.deepEqual(engine.frames,ref.world.frames);
    assert.equal(engine.work.length,5);
  }
  for(const key of ['ref','test','three','babylon']){
    const rounds=blocks.map(b=>b.runs.filter(r=>r.key===key)),runs=rounds.flat();
    assert.equal(runs.length,8);
    function stats(rows){
      const x=rows.toSorted((a,b)=>a-b);
      assert.ok(x.every(Number.isFinite));
      return [(x[(x.length-1)>>1]+x[x.length>>1])/2,x[Math.ceil(x.length*.95)-1],x[Math.ceil(x.length*.99)-1]];
    }
    const latency=part=>stats(runs.flatMap(r=>r.blocks.filter((b,i)=>b.batch===1&&part(i)).flatMap(b=>b.rows.map(x=>x[1]))));
    const bytes=(key==='ref'?ref.world:key==='test'?test.world:ref[key]).bytes;
    table.push({w,key,fps:rates(runs),rounds:rounds.map(rates),single:latency(()=>true),
      first16:latency(i=>!i),after16:latency(i=>!!i),boot:stats(runs.map(r=>r.boot)),
      firstInput:stats(runs.map(r=>r.blocks[0].rows[0][1])),memory:bytes.liveBytes/1048576});
  }
}
if(mode!=='--recorded'){
  const dir=mkdtempSync(join(tmpdir(),'wl-receivers-'));
  try{
    setup(dir);
    for(const k of files){
      const file=join(dir,k);
      mkdirSync(dirname(file),{recursive:true});
      writeFileSync(file,archive.files[k],{flag:'wx'});
    }
    const run=(script,...args)=>exec(dir,process.execPath,join(folder,script+'.mjs'),...args,dir).toString();
    assert.equal(run('bounds'),archive.files['bounds.log']);
    for(const mode of ['native','moving','mixed'])
      exec(dir,process.execPath,join(folder,'check.mjs'),'audit',dir,mode);
    const lines=run('time','audit').split('\n');
    for(const variant of ['ref','test']){
      const info=JSON.parse(lines.find(x=>x.startsWith(variant+' ')).slice(variant.length+1));
      console.log('build',variant,info.compileAndEmitMs.median);
      for(const {w,engines} of info.widths)for(const [id,data] of Object.entries(engines)){
        const row=table.find(t=>t.w===w&&t.key===(id==='world'?variant:id));
        const {median,p95,p99}=data.latencyMs;
        assert.deepEqual(row.single,[median,p95,p99]);
        assert.deepEqual(row.rounds,data.roundFps);
        assert.equal(row.fps,data.fps);
        assert.equal(row.memory,data.logicalBytes.liveBytes/1048576);
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
}
if(packing)writeFileSync(dest,bytes,{flag:'wx'});
console.log('archive',bytes.length,sha(bytes));
console.log(JSON.stringify(table));
