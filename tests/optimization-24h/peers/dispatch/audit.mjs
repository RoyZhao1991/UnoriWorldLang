// Check archive shape, device, actual changes to the command stream,
// all frame hashes and paired timing rows. Rebuild each page off line.
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {prepare,probe,patch,digest,revision,widths,names} from './pages.mjs';
import {exec} from '../snapshot.mjs';
import {measure,compare} from '../summary.mjs';
const [mode,source,target]=process.argv.slice(2);
assert.ok(source&&['check','pack','audit'].includes(mode));
const archive=mode==='audit';
const dir=archive?mkdtempSync(join(tmpdir(),'wl-queue-audit-')):resolve(source);
const peers=['three','babylon'],files=[];
const stages=mode==='check'?['quality']:['quality','times','repeat'];
for(const w of widths)for(const name of names){
  files.push('dispatch-'+name+'-'+w+'.json');
  for(const id of peers)for(const stage of stages)
    files.push(name+'-data/'+id+'/'+stage+'-'+w+'.json');
}
const header={revision,patch:digest(readFileSync(patch))};
try{
  if(archive){
    const content=JSON.parse(gunzipSync(readFileSync(source)));
    assert.deepEqual(content.header,header);
    assert.deepEqual(Object.keys(content.files),files);
    prepare(dir);
    for(const file of files){
      const path=join(dir,file);
      mkdirSync(dirname(path),{recursive:true});
      writeFileSync(path,content.files[file],{flag:'wx'});
    }
  }
  await probe(dir,false);
  const read=f=>JSON.parse(readFileSync(join(dir,f+'.json')));
  const report=[],pairs=new Map();
  let latest=0,earliest=Infinity;
  for(const w of widths){
    const base=read('base-data/three/quality-'+w);
    for(const name of names){
      const witness=read('dispatch-'+name+'-'+w);
      for(const id of peers){
        const get=key=>read(name+'-data/'+id+'/'+key+'-'+w);
        const q=get('quality'),ref=read('base-data/'+id+'/quality-'+w);
        latest=Math.max(latest,Date.parse(q.utc));
        assert.deepEqual(q.keys,base.keys);
        assert.equal(q.info.wasm,base.info.wasm);
        assert.equal(q.info.source,base.info.source);
        assert.equal(q.info[id],ref.info[id]);
        assert.deepEqual(q.world.device,witness.setup.device);
        for(const which of ['world',id]){
          const result=q[which];
          assert.deepEqual(result.frames,base.world.frames);
          assert.deepEqual(result.device,base.world.device);
          assert.equal(result.frames.length,112);
          assert.equal(result.samples,4);
          assert.deepEqual(result.errors,[]);
          assert.equal(result.bytes.liveBytes,ref[which].bytes.liveBytes);
          assert.equal(result.bytes.peakBytes,ref[which].bytes.peakBytes);
          assert.ok(result.bytes.complete);
          if(id==='three'){
            assert.equal(result.checkedPasses,112);
            assert.deepEqual(result.passes,base.world.passes);
          }
        }
        if(mode==='check')continue;
        const sets=['times','repeat'].map(get);
        for(const s of sets){
          earliest=Math.min(earliest,Date.parse(s.utc));
          assert.equal(s.header.info.world,witness.info.world);
          assert.equal(s.header.info.wasm,witness.info.wasm);
        }
        const runs=sets.flatMap(x=>x.runs);
        const world=measure(runs,'world',q.world,true),other=measure(runs,id,q[id],true);
        const pair={w,name,id,compileMs:sets.map(s=>s.compileMs),world,other,...compare(world,other)};
        const key=w+id;
        if(name==='base')pairs.set(key,pair);
        else pair.internal=compare(world,pairs.get(key).world);
        report.push(pair);
      }
    }
  }
  assert.ok(latest<earliest);
  if(mode!=='check'){
    for(const name of names){
      const original=JSON.parse(exec(join(dir,name),process.execPath,'tests/industry-orbit/current.mjs',join(dir,name+'-data')));
      for(const p of report.filter(p=>p.name===name)){
        const independent=original.find(r=>r.peer===p.id&&r.width===p.w);
        for(const k of ['world','other']){
          const a=p[k],b=independent[k];
          assert.equal(a.fps,b.fps);assert.deepEqual(a.rounds,b.rounds);
          assert.equal(a.singleMs.p50,b.latencyMs.median);
          assert.equal(a.singleMs.p95,b.latencyMs.p95);
          assert.equal(a.singleMs.p99,b.latencyMs.p99);
          assert.equal(a.liveBytes,b.liveBytes);
        }
      }
    }
    if(mode==='pack'){
      const entries=Object.fromEntries(files.map(f=>[f,readFileSync(join(dir,f),'utf8')]));
      writeFileSync(target,gzipSync(JSON.stringify({header,files:entries})),{flag:'wx'});
    }
    console.log(JSON.stringify({header,sha256:digest(readFileSync(archive?source:target)),report}));
  }
}finally{
  if(archive)rmSync(dir,{recursive:true,force:true});
}
