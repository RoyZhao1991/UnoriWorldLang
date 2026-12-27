// Hardware-only integration benchmark. Run alone, from the repository root:
//   node tests/continuum-bench.mjs > evidence/continuum.json
//   node tests/continuum-bench.mjs --check    # compile + Wasm, no browser
// The two variants use the same source, camera, native output, and GPU work.
// Only the compiler's optimization switch changes. No driver-side scene code.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir,cpus} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {ROOT} from './util.mjs';
import {launch} from './browser.mjs';

const source=join(ROOT,'examples/continuum/main.wl');
const digest=data=>createHash('sha256').update(data).digest('hex');
const isolate=process.argv.includes('--depth-only');
const schedule={
  rounds:2,points:98304,warmup:16,frames:68,burst:4,operations:11,
  phases:[{name:'knot',start:32},{name:'transport',start:236},{name:'globe',start:506}]
};
const sizes=[[1920,1080],[3840,2160]];
const variants=['unoptimized','optimized'];
const modes=['single','continuous'];
const inputs=Object.fromEntries(variants.map(name=>{
  const opt=isolate||name==='optimized',emptyDepth=name==='optimized';
  const c=compile(source,{portable:true,opt,emptyDepth});
  assert.equal(!!c.meta.emptyDepth,emptyDepth);
  assert.deepEqual(c.diags.list,[]);
  assert.equal(c.meta.cloud.count,schedule.points);
  assert.equal(c.meta.universe.adaptive,false);
  assert.equal(c.meta.cloud.density??1,1);
  assert.equal(c.meta.cloud.additive,true);
  assert.equal(c.meta.compute.readbacks.length,1);
  assert.equal(c.meta.compute.readbacks[0].words,4);
  const p=instantiate(c);p.init();
  const api=ports(p).api;
  const samples=[];
  let tick=0;
  for(const {start} of schedule.phases){
    while(tick<start+schedule.frames){p.tick();tick++;}
    p.view(0,1920,1080);
    samples.push(api.read());
  }
  const tables=c.meta.compute.buffers.filter(t=>t.immutable).map(t=>({
    name:t.name,count:t.count,sha256:digest(new Uint8Array(p.i32.buffer,t.addr,t.count*16))
  }));
  assert.deepEqual(tables.map(t=>t.count),[65536,65536,65536]);
  return [name,{html:webPage(c),metadata:{opt,emptyDepth,wasmBytes:c.wasm.length,compileMs:c.ms.total,
    stepSeconds:c.meta.tick,tables,samples,cloud:c.meta.cloud,cinema:c.meta.cinema??null}}];
}));
const metadata=Object.fromEntries(variants.map(name=>[name,inputs[name].metadata]));
for(const k of ['stepSeconds','tables','cloud','cinema'])assert.deepEqual(metadata.optimized[k],metadata.unoptimized[k]);
assert.equal(schedule.frames%schedule.burst,0);

// Serialized inside one browser evaluation per run. No CDP transfers, image
// reads or snapshot work inside normal frame timing intervals.
async function run(cfg,width,height,order){
  const queue=wl.renderer.device.queue,world=wl.world,compute=world.compute.stats;
  const sync=()=>queue.onSubmittedWorkDone();
  const now=()=>performance.now();
  const check=(ok,message)=>{if(!ok)throw Error(message);};
  const canvas=document.querySelector('canvas');
  check(canvas.width===width&&canvas.height===height&&wl.renderScale===1,'wrong native size or scale');
  const adapter=world.metrics().adapter;
  check(adapter.fallback===false&&!/swiftshader|llvmpipe/i.test(JSON.stringify(adapter)),'hardware adapter required');
  const images={};
  // Hash every RGBA byte of the same full-size images, including alpha.
  // Only digests and a few diagnostics leave the browser.
  async function capture(name){
    const data=await wl.pixels(0);
    check(data.length===width*height*4,'wrong image extent');
    const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
    const sha256=Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
    let bright=0,white=0;
    for(let i=0;i<data.length;i+=4){
      if(Math.max(data[i],data[i+1],data[i+2])>80)bright++;
      if(Math.min(data[i],data[i+1],data[i+2])>245)white++;
    }
    check(bright>5000&&white<width*height*.01,'blank or clipped image');
    check(world.metrics().cloud.drawn===cfg.points,'reduced particle count');
    images[name]={sha256,bright,white,output:wl.io.read()};
  }
  function draw(){
    // Pointer motion exercises the input queue, without triggering a pick.
    wl.push('pointer',0,0,0,0,0,0);
    check(!wl.step(1),'unexpected synchronous readback in steady playback');
    check(wl.frame(0),'renderer skipped a moving frame');
  }
  await sync();
  await capture('initial');
  check(wl.io.read().elapsed===0&&compute.downloaded===0,'initial simulation or transfer changed');
  const base=await world.snapshot();
  const rows=[];
  for(const mode of order){
    world.restore(base);
    await sync();
    let tick=0;
    const batch=mode==='single'?1:cfg.burst;
    for(const phase of cfg.phases){
      const skip=phase.start-cfg.warmup-tick;
      check(skip>=0,'overlapping measurement windows');
      if(skip)check(!wl.step(skip),'unexpected transfer on seek');
      for(let i=0;i<cfg.warmup;i++)draw();
      await sync();
      await capture(mode+'/'+phase.name+'/start');
      await sync();
      const before=compute.downloaded;
      const framesBefore=world.metrics().frames;
      const submissions=[],completed=[];
      for(let i=0;i<cfg.frames;i+=batch){
        const begin=now();
        for(let j=0;j<batch;j++)draw();
        const submitted=now();
        await sync();
        const end=now();
        submissions.push((submitted-begin)/batch);
        completed.push((end-begin)/batch);
      }
      tick=phase.start+cfg.frames;
      const m=world.metrics();
      check(m.frames-framesBefore===cfg.frames,'incorrect number of rendered frames');
      check(m.cloud.drawn===cfg.points&&wl.renderScale===1,'quality changed');
      check(compute.downloaded===before,'readback inside playback');
      check(Math.abs(wl.io.read().elapsed-tick/60)<.001,'simulation time changed');
      rows.push({mode,phase:phase.name,startTick:phase.start+1,endTick:tick,batch,submissions,completed});
      await capture(mode+'/'+phase.name+'/end');
    }
  }
  // Snapshot and click trials are intentionally separate. No draws during
  // these measurements. The extra reference restore is also outside timing.
  const snapshots=[],restores=[],clicks=[];
  let selected,computeSnapshotBytes;
  for(let i=-2;i<cfg.operations;i++){
    world.restore(base);
    await sync();
    const prior=compute.downloaded;
    const started=now();
    const state=await world.snapshot();
    await sync();
    const saved=now();
    computeSnapshotBytes=compute.downloaded-prior;
    const reset=now();
    world.restore(state);
    await sync();
    const restored=now();
    const initialBytes=compute.downloaded;
    const begin=now();
    wl.push('pointer',1,0,244/360,0,0,0);
    wl.push('pointer',2,0,244/360,0,0,0);
    await wl.step(1);
    await sync();
    const finish=now();
    const hit=wl.io.read().hit;
    check(compute.downloaded-initialBytes===16&&hit[0]>0,'click failed or readback size changed');
    if(selected)check(hit[0]===selected[0]&&hit[2]===selected[2],'non-reproducible pick');
    selected=hit;
    if(i>=0){
      snapshots.push(saved-started);restores.push(restored-reset);clicks.push(finish-begin);
    }
  }
  await capture('picked');
  const m=world.metrics();
  check(!wl.trap&&!wl.lost&&!wl.renderer.errors.length,'device loss or render error');
  return {adapter,browser:navigator.userAgent,width,height,scale:wl.renderScale,cloudDrawn:m.cloud.drawn,
    gpuKnownBytes:m.gpuKnownBytes,wasmBytes:m.wasmBytes,firstFrameMs:wl.firstFrameMs,
    rows,images,clicks,snapshots,restores,computeSnapshotBytes,selected};
}

function summary(values){
  assert.ok(values.length>0&&values.every(v=>Number.isFinite(v)&&v>=0));
  const a=values.slice().sort((x,y)=>x-y),n=a.length;
  return {samples:n,median:(a[(n-1)>>1]+a[n>>1])/2,p95:a[Math.ceil(n*.95)-1],p99:a[Math.ceil(n*.99)-1],
    mean:a.reduce((x,y)=>x+y)/n};
}
function summarize(runs){
  const report={};
  for(const mode of modes){
    const rows=runs.flatMap(r=>r.rows.filter(v=>v.mode===mode));
    const stats=list=>({submit:summary(list.flatMap(v=>v.submissions)),complete:summary(list.flatMap(v=>v.completed))});
    report[mode]={...stats(rows),byPhase:Object.fromEntries(schedule.phases.map(p=>[p.name,stats(rows.filter(r=>r.phase===p.name))]))};
  }
  for(const op of ['clicks','snapshots','restores'])report[op]=summary(runs.flatMap(r=>r[op]));
  return report;
}
function compare(runs){
  const results=Object.fromEntries(variants.map(name=>[name,summarize(runs.filter(r=>r.variant===name))]));
  const mismatches=[];
  const first=runs[0];
  for(const r of runs){
    assert.deepEqual(r.adapter,first.adapter);
    assert.equal(r.browser,first.browser);
    for(const [name,img] of Object.entries(r.images)){
      const canonical=name.replace('continuous/','single/');
      const baseline=first.images[canonical];
      if(img.sha256!==baseline.sha256||JSON.stringify(img.output)!==JSON.stringify(baseline.output))
        mismatches.push({variant:r.variant,round:r.round,name});
    }
  }
  const gate={identical:mismatches.length===0,mismatches};
  if(!gate.identical)return {gate,results,ratios:null};
  const ratios=Object.fromEntries(modes.map(mode=>[mode,Object.fromEntries(['median','p95','p99'].map(k=>
    [k,results.unoptimized[mode].complete[k]/results.optimized[mode].complete[k]]))]));
  return {gate,results,ratios};
}
const report={
  comparison:isolate?'Both optimized. Only the empty view-depth specialization changes.':'Compiler optimization disabled versus enabled.',
  sourceSha256:digest(readFileSync(source)),cpu:cpus()[0].model,node:process.version,sizes,schedule,metadata,
  units:'ms, nearest-rank P95 and P99. Per frame in single, per-frame averages of four-frame bursts in continuous.',
  scope:'Manual 60 Hz simulation, pointer move + tick + view + draw. Complete includes GPU queue drain. No scan-out or OS event delivery. Click includes input, tick and 16-byte pick transfer. Snapshot and restore include queue drain, no draw. Compute snapshot bytes exclude cloud data.',
  gate:'Full RGBA SHA-256 and exported state at tick 0, each window boundary and selected frame, across modes and rounds. No ratio for differing samples.',
  ratio:'Unoptimized / optimized completion time. Same compiler and renderer. No engine comparison.',
  measurements:[]
};
async function benchmark(){
  const dir=mkdtempSync(join(tmpdir(),'wl-continuum-bench-'));
  try{
    for(const name of variants)writeFileSync(join(dir,name+'.html'),inputs[name].html);
    for(const [width,height] of sizes){
      const browser=await launch({width,height,developer:false});
      const runs=[];
      try{
        for(let round=0;round<schedule.rounds;round++){
          const order=round%2?variants.slice().reverse():variants;
          for(const name of order){
            const url=pathToFileURL(join(dir,name+'.html')).href+'?manual=1&quality=native&size='+width+'x'+height;
            const page=await browser.page(url);
            try{
              await page.ready(60000);await page.settle();
              const stages=round%2?modes.slice().reverse():modes;
              const args=[schedule,width,height,stages].map(v=>JSON.stringify(v)).join(',');
              const result=await page.ev('('+run.toString()+')('+args+')',240000);
              assert.deepEqual(page.errors(),[]);
              runs.push({round,variant:name,...result});
            }finally{await page.close();}
          }
        }
      }finally{await browser.close();}
      report.measurements.push({width,height,...compare(runs),runs});
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
}
if(process.argv.includes('--check'))report.preflightOnly=true;
else await benchmark();
console.log(JSON.stringify(report,null,2));
