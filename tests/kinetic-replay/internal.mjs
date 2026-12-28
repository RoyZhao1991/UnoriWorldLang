import {projectRoot} from './source.mjs';
// Same-browser comparison between the two WorldLang render graphs. No Babylon
// page is served, imported by the browser or measured. The common host checks
// the pinned dependency version before binding its local HTTP port.
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const home=dirname(fileURLToPath(import.meta.url));
const [mode='plan',project=projectRoot,result=join(home,'evidence/internal'),...order]=process.argv.slice(2);
assert.ok(['measure','audit','plan'].includes(mode),'internal.mjs plan|measure|audit [project-root] [new-result-dir] [1920 3840]');
const widths=order.length?order.map(Number):[1920,3840];
assert.deepEqual(widths.slice().sort(),[1920,3840]);
const root=resolve(project),out=resolve(result),modules=resolve(process.env.WL_PEER_MODULES??join(root,'../speed-ref/node_modules'));
const names=['baseline','candidate'];
const temp=mkdtempSync(join(home,'.internal-'));
const get=(name,f)=>import(pathToFileURL(join(temp,name,'tests',f+'.mjs')).href);
const read=path=>JSON.parse(readFileSync(path));
const evidence=(name,file)=>read(join(home,'evidence',name,file+'.json'));
const mid=list=>{const a=list.slice().sort((x,y)=>x-y);return (a[1]+a[2])/2;};
try{
 const builds={};
 for(const name of names){
  const compile=spawnSync(process.execPath,[join(home,'replay.mjs'),name,'build',root,join(temp,name)],{stdio:['ignore','ignore','inherit']});
  if(compile.error||compile.status!==0)throw compile.error??Error('failed to assemble '+name);
  builds[name]=await get(name,'kinetic-peer/build');
 }
 const {session}=await get('baseline','orbit-peer/host');
 const {timed,analyze,schedule}=await get('baseline','orbit-peer/timings');
 const {validate}=await get('baseline','orbit-peer/quality');
 const {digest}=await get('baseline','scatter-beam');
 const {ready,controls,keys}=builds.baseline;
 const ids=schedule.map(v=>v==='world'?v:'candidate');
 assert.deepEqual(keys,builds.candidate.keys);
 assert.equal(ready.toString(),builds.candidate.ready.toString());
 if(mode==='measure'){
  if(existsSync(out))throw Error('use a new output directory');
  mkdirSync(out,{recursive:true});
 }
 const report=[];
 for(const w of widths){
  const pages={},quality={},compileMs={},info={};
  let sequence;
  for(const [i,name] of names.entries()){
   const key=i?'candidate':'world';
   const q=evidence(name,'timing-a/quality-'+w);
   const normal=builds[name].makePages(w,false);
   const probe=builds[name].makePages(w,true);
   validate(q,w,probe.info);
   const full=evidence(name,'full-a/sequence-'+w);
   assert.deepEqual(full.info,probe.info);
   assert.deepEqual(full.failures,[]);
   assert.deepEqual(full.keys,keys);
   assert.deepEqual(full.world.frames,full.babylon.frames);
   assert.deepEqual(full.world.frames.slice(0,16),q.world.frames);
   assert.equal(full.world.frames.length,112);
   assert.deepEqual(full.world.device,q.world.device);
   assert.deepEqual(evidence(name,'timing-a/times-'+w).header.info,normal.info);
   assert.equal(q.world.resolve.passes,17);
   assert.ok(!normal.pages.world.includes('globalThis.readOrbit='));
   if(i===0)sequence=full.world;
   else{
    assert.deepEqual(full.world.frames,sequence.frames);
    assert.deepEqual(full.world.device,sequence.device);
    for(const k of ['source','wasm','shader'])assert.equal(normal.info[k],info.world[k]);
   }
   pages[key]=normal.pages.world;
   compileMs[key]=normal.compileMs;
   info[key]=normal.info;
   quality[key]=q.world;
  }
  const tick=controls();
  for(const [i,f] of sequence.frames.entries()){
   assert.deepEqual(f.state,tick(keys[i%keys.length]));
   for(const k of ['hdr','rgba'])assert.match(f[k],/^[0-9a-f]{64}$/);
   assert.equal(f.coverage,w*w*9/16);
  }
  const header={w,info,probe:digest(timed.toString()),quality:digest(JSON.stringify(sequence.frames)),keys,ids};
  const file=join(out,'internal-'+w+'.json');
  if(mode==='plan'){console.log(w,header.quality,ids.join(' '));continue;}
  if(mode==='measure'){
   const data={header,utc:new Date().toISOString(),compileMs,runs:[]};
   try{
    await session(w,pages,async open=>{
     for(const [i,id] of ids.entries())await open(id,async(p,start)=>{
      const setup=await ready('world',p,w,start);
      assert.deepEqual(setup.device,sequence.device);
      const reverse=(i+(i>>2))%2;
      const samples=await p.ev('('+timed+')('+JSON.stringify(keys)+','+reverse+')',120000);
      data.runs.push({id,...setup,samples});
     });
    },modules);
   }finally{
    data.endUTC=new Date().toISOString();
    writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
   }
  }
  const data=read(file);
  const {world:baseline,candidate}=analyze(data,{data:quality},header,'candidate');
  for(const run of data.runs){
   let index=16;
   for(const {n,rows} of run.samples)for(const row of rows){
    index+=n;
    assert.deepEqual(row[2],sequence.frames[index-1].state);
   }
   assert.equal(index,112);
  }
  for(const entry of [baseline,candidate])entry.medianBoot=mid(entry.boot);
  report.push({w,utc:data.utc,endUTC:data.endUTC,compileMs:{baseline:data.compileMs.world,candidate:data.compileMs.candidate},
    frames:112,hash:header.quality,baseline,candidate,speedup:candidate.fps/baseline.fps,
    rounds:candidate.rounds.map((fps,i)=>fps/baseline.rounds[i])});
 }
 if(mode!=='plan')console.log(JSON.stringify(report,null,2));
}finally{rmSync(temp,{recursive:true,force:true});}
