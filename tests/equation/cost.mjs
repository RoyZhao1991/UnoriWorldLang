// node tests/equation/cost.mjs --check | --measure [new-file] | --audit [file]
// GPU search probe only. Each dispatch has 16,384 slots, of which 11,516
// carry queries. Four threads repeat each search to emit four vec4 records.
// The remaining zero slots hit the invalid-input path. Throughput counts
// logical queries once. No frame, Wasm simulation step or readback is timed.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createServer} from 'node:http';
import {cpus,loadavg} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {edition} from './edition.mjs';
import {collect,ticks} from '../branches/fold-lines.mjs';
import {launch} from '../browser.mjs';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';

// One initial dispatch, then two blocks of measured dispatches. Compare
// the actual output to the version's own certified probe before and after.
// crypto.subtle runs after readback and outside every measurement.
async function bench({a,b,n,k,plan,expected,reverse}){
 const g=wl.world.compute,queue=wl.renderer.device.queue;
 const start={...g.stats};
 const decode=s=>new Float32Array(Uint8Array.fromBase64(s).buffer);
 const run=()=>g.tick(wl.prog.meta.tick);
 g.write('queries',decode(a));g.write('options',decode(b));
 await queue.onSubmittedWorkDone();
 const check=async()=>{
  const all=await g.read('results');
  if(all.length!==plan.slots*16)throw Error('invalid result length');
  for(let i=n;i<plan.slots;i++)if(all[i*16+15]!==3)throw Error('invalid padding');
  const hash=await crypto.subtle.digest('SHA-256',all.subarray(0,n*16));
  const got=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
  if(got!==expected)throw Error('mismatched '+k+'-start digest '+got+' expected '+expected);
  return got;
 };
 const begin=performance.now();
 run();
 await queue.onSubmittedWorkDone();
 const first=performance.now()-begin;
 const before=await check(),blocks=[];
 for(const count of reverse?[plan.batch,1]:[1,plan.batch]){
  const samples=[],repeats=count===1?plan.single:plan.groups;
  for(let i=0;i<repeats;i++){
   const t=performance.now();
   for(let j=0;j<count;j++)run();
   const submit=performance.now();
   await queue.onSubmittedWorkDone();
   const end=performance.now();
   samples.push([Math.round((submit-t)*1e6),Math.round((end-t)*1e6)]);
  }
  blocks.push({count,samples});
 }
 const after=await check();
 if(wl.trap||wl.lost||wl.renderer.errors.length)throw Error('device failed');
 const {dispatches,uploaded,downloaded}=g.stats;
 return {k,first,before,after,blocks,dispatches:dispatches-start.dispatches,
  uploaded:uploaded-start.uploaded,downloaded:downloaded-start.downloaded};
}

// A second comparison can supply its own pair of editions and stricter
// output gates without changing the timing function or archived probe hash.
export async function runCost(comparison){
const ids=comparison?.ids??['previous','search'];
const [oldId,newId]=ids;
const dir=join(ROOT,'evidence/equation');
const [mode='--audit',path=join(dir,comparison?.filename??'cost.json')]=process.argv.slice(2);
assert.ok(['--audit','--measure','--check'].includes(mode));
if(mode==='--measure')assert.ok(!existsSync(path),'use a fresh result path');
const starts=[9,25],order=[oldId,newId,newId,oldId,newId,oldId,oldId,newId];
const plan={single:32,groups:8,batch:4,slots:16384,records:4};
const stages=i=>i%2?[...starts].reverse():starts;
const reverse=i=>Boolean((i+(i>>2))%2);
const input=[],times=[];
for(const tick of ticks){
 const {s,pixels}=collect(tick);
 const angle=.033*Math.sin(.52*s),x=Math.cos(angle),y=Math.sin(angle);
 for(const {p} of pixels){
  input.push(p[0]+3*x-3.6,p[1]+3*y-.6,-.6*x,-.6*y);
  times.push(s);
 }
}
const n=times.length,queries=Float32Array.from(input);
assert.equal(n,11516);
const options=Object.fromEntries(starts.map(k=>[k,new Float32Array(times.flatMap(s=>[s,1e-7,k,.065]))]));
const choices=starts.map(k=>[k,digest(options[k])]);
const pages={},versions={},compileMs={};
for(const id of ids){
 const {c,page,hash,compileMs:elapsed}=await (comparison?comparison.build(id):edition(id===oldId));
 const bytes=readFileSync(join(dir,(comparison?.reference??id)+'.json')),evidence=JSON.parse(bytes);
 const key={wasm:digest(c.wasm),page:hash,inputs:digest(queries),choices,n};
 if(!comparison)assert.deepEqual(evidence.key,key,id+' search evidence does not match the executable or inputs');
 const {buffers,jobs}=c.meta.compute;
 assert.deepEqual(buffers.map(b=>[b.name,b.width,b.count]),[['queries',4,16384],['options',4,16384],['results',4,65536]]);
 assert.deepEqual(jobs.map(j=>[j.name,j.rate,j.target,j.reads]),[['capture','tick','results',['queries','options']]]);
 const {adapter,reports:{gpu}}=evidence;
 assert.ok(adapter&&!adapter.fallback);
 assert.deepEqual(gpu.map(r=>r.trials),starts);
 const reference={};
 for(const {trials,queries:count,digest:hash,exactSet,branches,within1} of gpu){
  assert.equal(count,n);
  assert.match(hash,/^[0-9a-f]{64}$/);
  assert.ok(within1>0&&within1<=exactSet&&exactSet<=n&&branches<=3*n);
  reference[trials]={hash,exactSet,branches,within1};
 }
 pages['/'+id]=page;
 compileMs[id]=elapsed;
 versions[id]={key,evidence:digest(bytes),adapter,reference,wasmBytes:c.wasm.length,
  kernel:digest(jobs[0].code),wgslBytes:Buffer.byteLength(jobs[0].code),pageBytes:Buffer.byteLength(page)};
 if(comparison)versions[id].dispatch=comparison.describe({id,c,key,evidence});
}
assert.deepEqual(versions[oldId].adapter,versions[newId].adapter);
assert.notEqual(versions[oldId].kernel,versions[newId].kernel);

const header={plan,order,versions,probe:digest(bench.toString()),n,
 ...(comparison?{gate:digest(comparison.gate.toString())}:{validSearches:n*4,invalidLanes:(plan.slots-n)*4})};
const inputs=(id,k,i)=>({a:Buffer.from(queries.buffer).toString('base64'),b:Buffer.from(options[k].buffer).toString('base64'),
 n,k,plan,expected:versions[id].reference[k].hash,reverse:reverse(i)});

async function measure(){
 const browser=await launch({width:320,height:180,developer:false});
 const server=createServer((req,res)=>{
  const page=pages[req.url.split('?')[0]];
  if(!page){res.writeHead(204);res.end();return;}
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
   'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'});
  res.end(page);
 });
 const record={header,compileMs,cpu:cpus()[0]?.model,utc:new Date().toISOString(),runs:[]};
 try{
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const open=id=>browser.page('http://127.0.0.1:'+server.address().port+'/'+id+'?manual=1&quality=native&size=320x180');
  if(comparison)record.checks=await comparison.verify({open,header,inputs,starts,path});
  for(const [i,id] of order.entries()){
   const load=loadavg(),start=performance.now();
   const p=await open(id);
   try{
    await p.ready(45000);
    const setup=await p.ev(`(async()=>{
     await wl.renderer.device.queue.onSubmittedWorkDone();
     const {adapter,compute,wasmBytes,gpuKnownBytes}=wl.world.metrics();
     const {bytes,clockBytes,timingBytes}=compute;
     return {adapter,agent:navigator.userAgent,isolated:crossOriginIsolated,
      bytes,clockBytes,timingBytes,wasmBytes,gpuKnownBytes};
    })()`);
    const boot=performance.now()-start;
    assert.deepEqual(setup.adapter,versions[id].adapter);
    assert.ok(setup.isolated);
    const tests=[];
    for(const k of stages(i)){
     const args=inputs(id,k,i);
     try{tests.push(await p.ev('('+bench+')('+JSON.stringify(args)+')',120000));}
     catch(error){
      if(comparison)await comparison.failure({p,id,args,path,error});
      throw error;
     }
    }
    assert.deepEqual(p.errors(),[]);
    record.runs.push({id,load,boot,setup,tests});
    console.error(i+1,id,'dispatch ms',tests.map(t=>t.first.toFixed(3)));
   }finally{await p.close();}
  }
 }finally{server.close();await browser.close();}
 return {...record,endUTC:new Date().toISOString()};
}
function stats(values){
 const a=values.slice().sort((x,y)=>x-y),n=a.length;
 const p=x=>a[Math.ceil(n*x)-1];
 return {n,median:(a[n/2-1]+a[n/2])/2,p95:p(.95),p99:p(.99)};
}
function audit({header:saved,compileMs,runs,checks}){
 if(comparison)comparison.audit({header,starts,checks});
 assert.deepEqual(saved,header);
 assert.deepEqual(runs.map(r=>r.id),order);
 for(const [i,{id,boot,setup,tests}] of runs.entries()){
  assert.ok(compileMs[id]>0&&boot>0&&setup.isolated&&setup.wasmBytes>0);
  assert.equal(setup.agent,runs[0].setup.agent);
  assert.deepEqual(setup.adapter,versions[id].adapter);
  assert.equal(setup.bytes,plan.slots*16*6*2);
  assert.equal(setup.timingBytes,0);
  assert.ok(setup.gpuKnownBytes>=setup.bytes);
  assert.deepEqual(tests.map(t=>t.k),stages(i));
  for(const r of tests){
   const hash=versions[id].reference[r.k].hash;
   assert.equal(r.before,hash);assert.equal(r.after,hash);
   assert.ok(r.first>0);
   assert.equal(r.dispatches,1+plan.single+plan.batch*plan.groups);
   assert.equal(r.uploaded,n*32);
   assert.equal(r.downloaded,plan.slots*64*2);
   assert.deepEqual(r.blocks.map(b=>b.count),reverse(i)?[plan.batch,1]:[1,plan.batch]);
   for(const {count,samples} of r.blocks){
    assert.equal(samples.length,count===1?plan.single:plan.groups);
    for(const [cpu,total] of samples)assert.ok(Number.isSafeInteger(cpu)&&Number.isSafeInteger(total)&&cpu>=0&&total>=cpu&&total>0);
   }
  }
 }
 return starts.map(k=>{
  const results={};
  for(const id of ids){
   const group=runs.filter(r=>r.id===id);
   const tests=group.map(r=>r.tests.find(t=>t.k===k));
   const rows=(set,count)=>set.flatMap(r=>r.blocks.find(b=>b.count===count).samples);
   const singles=rows(tests,1);
   const rate=set=>{
    const a=rows(set,plan.batch);
    return n*plan.batch*a.length*1e9/a.reduce((s,r)=>s+r[1],0);
   };
   results[id]={queriesPerSecond:rate(tests),halves:[rate(tests.slice(0,2)),rate(tests.slice(2))],
    latencyMs:stats(singles.map(r=>r[1]/1e6)),submitMs:stats(singles.map(r=>r[0]/1e6)),
    firstMs:stats(tests.map(t=>t.first)),bootMs:stats(group.map(r=>r.boot)),
    storageBytes:group[0].setup.bytes,clockBytes:group[0].setup.clockBytes};
  }
  return {starts:k,...results,ratio:results[newId].queriesPerSecond/results[oldId].queriesPerSecond};
 });
}
if(mode==='--check')console.log(JSON.stringify(header));
else{
 const record=mode==='--measure'?await measure():JSON.parse(readFileSync(path));
 const summary=audit(record);
 if(mode==='--measure')writeFileSync(path,JSON.stringify({...record,summary})+'\n',{flag:'wx'});
 else assert.deepEqual(record.summary,summary);
 console.log(JSON.stringify(summary,null,2));
}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await runCost();
