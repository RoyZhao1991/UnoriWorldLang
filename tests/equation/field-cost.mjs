// node tests/equation/field-cost.mjs --cpu
// node tests/equation/field.mjs --measure NEW-DIR 1920 3840
// node tests/equation/field-cost.mjs --measure NEW-DIR 1920 3840
// node tests/equation/field-cost.mjs --audit NEW-DIR 1920 3840
// --quick and --audit-quick use one ABBA block and separate filenames.
// All frames are manual. Browser wall time covers tick/input delivery,
// view, compute, render, HUD updates, submission and queue completion.
// The external CDP input dispatch, waits between events, instrumentation,
// readback, browser composition, presentation and vsync are not timed.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build,states,sequence,input,keys,count} from './field.mjs';
import {instantiate} from '../../wl.mjs';
import {launch} from '../browser.mjs';
import {resources} from '../orbit-peer/observe.mjs';
import {digest} from '../scatter-beam.mjs';

const [mode='--cpu',directory,...sizes]=process.argv.slice(2);
assert.ok(['--cpu','--measure','--quick','--audit','--audit-quick'].includes(mode));
const cpu=mode==='--cpu',quick=mode.endsWith('quick'),measure=mode==='--measure'||mode==='--quick';
const widths=sizes.length?sizes.map(Number):[1920,3840];
assert.ok(widths.every(w=>[320,1920,3840].includes(w))&&new Set(widths).size===widths.length);
const dir=resolve(directory??'.'),ids=['ungrouped','grouped'];
const order=Array.from(quick?'ABBA':'ABBABAAB',k=>ids[+(k==='B')]);
const frames=sequence.reduce((n,e)=>n+Math.max(1,e.ticks??1),0);
const batch=8;
const batches=i=>(i+(i>>2))%2?[batch,1]:[1,batch];
const hash=v=>digest(JSON.stringify(v));
const here=fileURLToPath(import.meta.url),qualityScript=fileURLToPath(new URL('./field.mjs',import.meta.url));
const file=w=>join(dir,(quick?'quick-cost-':'cost-')+w+'.json');
const scope={
 manual:true,queue:'WebGPU onSubmittedWorkDone after each block; no frame pacing or presentation',
 range:'Before wl.step through wl.frame and queue completion. One frame per tick plus opening.',
 excluded:'External CDP input, event gaps, startup, resource probe, checkpoints and quality readbacks',
 latency:'One outstanding frame',throughput:'At most 8 outstanding frames; drain at each input boundary',
 units:'Samples [submit us, completed us], wall clock rounded to us; startup and compile in ms',
 compile:'Node compile, verify, package HTML and build assertions; same process in page order',
 startup:'Navigation to first completed boot frame; fresh page, fresh Chrome profile per four visits',
 resources:'Runtime known bytes on timing pages; separate requested WebGPU allocation probe'
};
if(!cpu){
 assert.ok(directory);
 if(measure)for(const w of widths)assert.ok(!existsSync(file(w)),'use a new timing path');
 // Re-run the stand-alone physical, HDR, display, input and device gates.
 execFileSync(process.execPath,[qualityScript,'--audit',dir,...widths.map(String)],{stdio:'inherit'});
}
const models={},compile=[];
for(const id of (cpu||measure?order:ids)){
 const m=build(id==='grouped');
 if(models[id])assert.deepEqual(m.info,models[id].info);
 models[id]=m;compile.push({id,ms:m.compileMs});
}
const info=Object.fromEntries(ids.map(id=>[id,models[id].info]));
for(const key of ['source','raster','triangles'])assert.equal(info.grouped[key],info.ungrouped[key]);
assert.notEqual(info.grouped.kernel,info.ungrouped.kernel);
assert.equal(frames,158);

// Prove that rendering the intervening ticks and replaying from KeyR
// preserves the 15 checkpoints independently of the measured browser.
function cpuReplay(c,w,expected){
 const p=instantiate(c),h=w*9/16;p.init();
 for(let repeat=0;repeat<3;repeat++)for(const [i,{key,pointer,wheel,ticks=1}] of sequence.entries()){
  if(key){p.key(key,1);p.key(key,0);}
  if(pointer){
   const [k,x,y]=pointer;
   p.pointer(k,(x-.5)*2*w/h,1-2*y,0,0,0);
  }
  if(wheel)p.pointer(3,0,0,0,wheel,0);
  let hud;
  for(let j=0;j<Math.max(1,ticks);j++){
   if(ticks)p.tick();
   p.view(0,w,h);hud=p.drain().hud.map(v=>v.text);
  }
  const state=Object.fromEntries(keys.map(k=>[k,p.state('main.'+k)]));
  assert.deepEqual(JSON.parse(JSON.stringify({state,hud})),expected[i],sequence[i].name);
 }
}

// These two functions are evaluated directly in the unmodified HTML.
function setup(){
 const c=document.getElementById('gpu'),m=wl.world.metrics();
 return {device:{adapter:m.adapter,agent:navigator.userAgent,storage:wl.world.compute.stats.bytes},
  size:[c.width,c.height,wl.renderScale],format:c.getContext('webgpu').getConfiguration().format,
  firstFrameMs:wl.firstFrameMs,navigationMs:wl.navigationMs,load:wl.load,
  wasmBytes:m.wasmBytes,gpuKnownBytes:m.gpuKnownBytes,bytes:m.bytes};
}
async function eventFrames(ticks,block,keys,count){
 const q=wl.renderer.device.queue,g=wl.world.compute.stats;
 const {dispatches,uploaded,downloaded}=g,rows=[];
 const n=block?Math.max(1,ticks):1;
 for(let i=0;i<n;){
  const end=Math.min(n,i+(block||1)),step=block?Math.min(1,ticks):ticks;
  const start=performance.now();
  for(;i<end;i++)if(wl.step(step)||!wl.frame(0))throw Error('unexpected wait or draw failure');
  const submit=performance.now();
  await q.onSubmittedWorkDone();
  const finish=performance.now();
  rows.push([Math.round((submit-start)*1000),Math.round((finish-start)*1000)]);
 }
 if(wl.lost||wl.trap||wl.renderScale!==1||wl.renderer.errors.length||
    g.dispatches-dispatches!==n||g.downloaded!==downloaded||
    !wl.stats().views.some(v=>v.instances===count&&v.triangles===8*count))throw Error('invalid workload');
 const state=Object.fromEntries(keys.map(k=>[k,wl.state('main.'+k)]));
 const hud=Array.from(document.querySelectorAll('#hud text'),n=>n.textContent);
 return {rows,state,hud,dispatches:g.dispatches-dispatches,uploaded:g.uploaded-uploaded};
}
async function replay(tab,w,block,expected){
 const states=[],samples=[];
 let dispatches=0,uploaded=0;
 for(const [i,e] of sequence.entries()){
  await input(tab,e,w);
  const args=JSON.stringify([e.ticks??1,block,keys,count]);
  const {rows,state,hud,...stats}=await tab.ev('('+eventFrames+')(...'+args+')',90000);
  assert.deepEqual({state,hud},expected[i],e.name);
  states.push({state,hud});samples.push(...rows);
  dispatches+=stats.dispatches;uploaded+=stats.uploaded;
 }
 return {block,states:hash(states),samples,dispatches,uploaded};
}
async function visit(browser,id,w,expected,passes){
 const tab=await browser.page('about:blank');
 try{
  if(!passes)await tab.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+resources+')()'});
  const url=pathToFileURL(join(dir,id+'.html')).href+'?manual=1&quality=native&size='+w+'x'+w*9/16;
  await tab.cdp('Page.navigate',{url});await tab.ready(60000);
  const boot=await tab.ev('('+setup+')()');
  const out={id,boot};
  if(passes){
   assert.ok(await tab.ev('!globalThis.orbitBytes&&!globalThis.readOrbit'));
   // Warm up on the original checkpoints. KeyR restores the opening state.
   await replay(tab,w,0,expected);
   out.runs=[];
   for(const block of passes)out.runs.push(await replay(tab,w,block,expected));
  }else{
   await replay(tab,w,batch,expected);
   out.allocations=await tab.ev('orbitBytes()');
  }
  out.after=await tab.ev('('+setup+')()');
  assert.deepEqual(tab.errors(),[]);
  return out;
 }catch(e){console.error(tab.errors().slice(0,3));throw e;}
 finally{await tab.close();}
}
function distribution(a){
 const sorted=a.slice().sort((a,b)=>a-b);
 const value=p=>sorted[Math.ceil(p*a.length)-1];
 return {n:a.length,median:(sorted[(a.length-1)>>1]+sorted[a.length>>1])/2,
  p95:value(.95),p99:value(.99),max:sorted.at(-1)};
}
const sum=a=>a.reduce((s,v)=>s+v,0);
function audit(data,header,device){
 assert.deepEqual(data.header,header);
 const {w}=header;
 assert.deepEqual(data.compile.map(v=>v.id),order);
 assert.ok(data.compile.every(v=>v.ms>0));
 assert.deepEqual(data.rows.map(r=>r.id),order);
 assert.deepEqual(data.resources.map(r=>r.id),ids);
 for(const [i,r] of [...data.rows,...data.resources].entries()){
  for(const b of [r.boot,r.after]){
   assert.deepEqual(b.device,device);
   assert.deepEqual(b.size,[w,w*9/16,1]);
   assert.equal(b.format,data.rows[0].boot.format);
   assert.ok(!b.device.adapter.fallback&&b.firstFrameMs>0&&b.navigationMs>0&&b.wasmBytes>0&&b.gpuKnownBytes>0);
  }
  if(i>=order.length){
   assert.ok(r.allocations.complete&&r.allocations.liveBytes>0&&r.allocations.peakBytes>=r.allocations.liveBytes);
   continue;
  }
  assert.deepEqual(r.runs.map(v=>v.block),batches(i));
  for(const v of r.runs){
   assert.equal(v.states,header.states);
   assert.equal(v.dispatches,frames);
   assert.equal(v.uploaded,data.rows[0].runs.find(b=>b.block===v.block).uploaded);
   assert.equal(v.samples.length,sum(sequence.map(e=>Math.ceil(Math.max(1,e.ticks??1)/v.block))));
   for(const [cpu,wall] of v.samples)assert.ok(cpu>=0&&wall>=cpu&&wall>0);
  }
 }
 function report(id){
  const list=data.rows.filter(r=>r.id===id);
  const samples=(block,rows=list)=>rows.flatMap(r=>r.runs.find(v=>v.block===block).samples);
  const fps=rows=>1e6*frames*rows.length/sum(samples(batch,rows).map(v=>v[1]));
  const alloc=data.resources.find(r=>r.id===id).allocations;
  return {latencyMs:distribution(samples(1).map(v=>v[1]/1000)),
   submitMs:distribution(samples(1).map(v=>v[0]/1000)),fps:fps(list),visits:list.map(r=>fps([r])),
   rounds:Array.from({length:list.length/2},(_,i)=>fps(list.slice(i*2,i*2+2))),
   compileMs:data.compile.filter(r=>r.id===id).map(v=>v.ms),navigationMs:list.map(r=>r.boot.navigationMs),
   firstFrameMs:list.map(r=>r.boot.firstFrameMs),wasmBytes:list[0].after.wasmBytes,
   gpuKnownBytes:list[0].after.gpuKnownBytes,liveBytes:alloc.liveBytes,peakBytes:alloc.peakBytes};
 }
 const a=report(ids[0]),b=report(ids[1]);
 return {w,order,frames,ungrouped:a,grouped:b,speedup:b.fps/a.fps};
}
for(const w of widths){
 const expected=states(models.ungrouped.c,w);
 assert.deepEqual(expected,states(models.grouped.c,w));
 for(const id of ids)cpuReplay(models[id].c,w,expected);
 if(cpu){
  console.log(JSON.stringify({w,frames,order,compile,states:hash(expected),info}));continue;
 }
 const quality=readFileSync(join(dir,'quality-'+w+'.json'));
 const gate=JSON.parse(quality);
 assert.deepEqual(gate.header,{w,sequence,count,info});
 const header={w,order,frames,batch,sequence,keys,count,scope,info,states:hash(expected),
  quality:digest(quality),field:digest(readFileSync(qualityScript)),script:digest(readFileSync(here)),
  resources:digest(resources.toString())};
 if(measure){
  for(const id of ids)assert.equal(digest(readFileSync(join(dir,id+'.html'))),info[id].page);
  const data={header,utc:new Date().toISOString(),compile,rows:[],resources:[]};
  for(let offset=0;offset<order.length;offset+=4){
   const b=await launch({width:w,height:w*9/16,developer:false});
   try{
    for(let i=offset;i<offset+4;i++){
     const r=await visit(b,order[i],w,expected,batches(i));
     data.rows.push(r);console.log(w,i,r.id,r.boot.firstFrameMs);
    }
    if(offset+4===order.length)for(const id of ids)data.resources.push(await visit(b,id,w,expected));
   }finally{await b.close();}
  }
  const result=audit(data,header,gate.ungrouped.setup);
  writeFileSync(file(w),JSON.stringify(data)+'\n',{flag:'wx'});
  console.log(JSON.stringify(result));
 }else console.log(JSON.stringify(audit(JSON.parse(readFileSync(file(w))),header,gate.ungrouped.setup)));
}
