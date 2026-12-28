// Time recurring layouts after warmup on complete Wasm pages. The timer
// includes input, update, rendering and queue completion, not decompression.
// A separate interaction sequence checks pixels and feedback on both
// complete and packed pages. It is not a capture of every timed frame.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {file,build,press} from './resident-rays.mjs';
import {ROOT} from './util.mjs';
import {webPage} from '../src/web.mjs';
import {digest} from './architecture-build.mjs';
import {frame} from './grazing-replay.mjs';
import {openPages} from './scatter-beam.mjs';
import {stats} from './beam-cost.mjs';

const [action,folder=join(ROOT,'evidence/residerays')]=process.argv.slice(2);
const reference='495ab6bb7500b6e8f33c31e240efb8d003eae9a4';
const variants=['rebuild','reuse'];
function pair(){
  const t=performance.now(),program=build(),compileMs=performance.now()-t;
  assert.ok(program.proof.ok&&!program.meta.universe.adaptive);
  const pages={},meta={reference,source:digest(readFileSync(file)),wasm:digest(program.wasm),pages:{}};
  const pageMs={};
  for(const key of variants)for(const packed of [true,false]){
    const c=packed?program:{...program,streaming:null},id=key+(packed?'Packed':'');
    const stamp=performance.now();
    pages[id]=webPage(c,null,{reuseRayPages:key==='reuse'});
    pageMs[id]=performance.now()-stamp;
    meta.pages[id]=digest(pages[id]);
  }
  // Previously committed web runtime (git archive 495ab6b -- src runtime).
  assert.equal(meta.pages.rebuild,'601a79429e6c9ba2bfca8d3be61e98c8a0ea2ad6869927c9a9637d3ebde6dcee');
  assert.equal(meta.pages.rebuildPacked,'5e4a2801af7db75d8fec4039435c7f8cacbd6077a187c02785f4d26fd157962c');
  return {pages,meta,compileMs,pageMs};
}
const config={warmup:8,frames:32};
async function batch({width,height,warmup,frames},n){
  const r=wl.renderer,s=wl.world.cinema.stats,q=r.device.queue;
  const canvas=document.querySelector('canvas');
  if(canvas.width!==width||canvas.height!==height||wl.renderScale!==1||
    wl.prog.sections.detail||wl.prog.meta.universe.adaptive)throw Error('Unexpected setup');
  const keys=wl.prog.meta.keys,inputs=[keys.Digit2,keys.Digit1],faces=[3434,2654,1718,2498];
  const rows=[],states=[];
  await q.onSubmittedWorkDone();
  const measure=()=>({ticks:wl.world.metrics().ticks,frames:s.frames,hash:wl.hash(),
    builds:s.rayBuilds,hits:s.rayPlanHits??0,partitions:s.rayPartitions,
    uploaded:r.geometry.uploaded,evicted:r.geometry.evictions});
  let start;
  for(let i=-warmup;i<frames;i+=n){
    if(i===0)start=measure();
    const t=performance.now();
    for(let j=i;j<i+n;j++){
      const k=inputs[j&1];
      wl.push('key',k,1);wl.push('key',k,0);
      if(wl.step(1)||!wl.frame(0)||s.rayTriangles!==faces[j&3])throw Error('missed edit or detail switch');
    }
    const sent=performance.now();
    await q.onSubmittedWorkDone();
    const done=performance.now();
    if(i>=0){
      rows.push([sent-t,done-t]);
      states.push(wl.hash());
    }
  }
  if(wl.lost||wl.trap||r.errors.length)throw Error('render failure');
  const m=wl.world.metrics();
  return {n,rows,states,start,end:measure(),adapter:m.adapter,browser:navigator.userAgent,
    bytes:m.gpuKnownBytes,wasm:m.wasmBytes,host:m.geometryHostBytes,
    // Legacy key names the capacity at the batch boundary, not a sampled peak.
    peakGeometry:r.geometry.capacity,cache:s.rayCacheBytes,plans:s.rayPlanBytes??0,
    firstFrameMs:wl.firstFrameMs};
}
const sequence=[null,'Digit2','Digit1','Digit2','Digit1','KeyC','Digit2','Digit1','Digit2','Digit1',
  'Space','Digit2','Digit1','Digit2','Digit1','KeyR'];
async function measure(height){
  const {pages,...info}=pair(),width=height*16/9,options={width,height,...config};
  const runs=[],shots={},utc=new Date().toISOString();
  for(let round=0;round<2;round++){
    const [a,b]=round?variants.toReversed():variants;
    await openPages(width,pages,async open=>{
      for(const [index,id] of [a,b,b,a].entries()){
        const groups=await open(id,async p=>{
          const result=[];
          for(const n of (round+index)%2?[1,8]:[8,1])
            result.push(await p.ev('('+batch+')('+JSON.stringify(options)+','+n+')',120000));
          return result;
        });
        runs.push({round,id,groups});
      }
    });
  }
  await openPages(width,pages,async open=>{
    for(const id of Object.keys(pages)){
      shots[id]=await open(id,async p=>{
        const rows=[];
        for(const key of sequence){
          if(key)await press(p,key);
          const shot=await p.ev('('+frame+')(0,'+width+')',90000);
          const stats=await p.ev('({hits:wl.world.cinema.stats.rayPlanHits??0,levels:wl.state("mirror-resident.status"),evicted:wl.prog.sections.detail?.stats.evicted??0})');
          rows.push({key,...shot,...stats});
        }
        return rows;
      });
    }
  });
  return {options,utc,...info,runs,shots};
}
function report(data,h){
  const {meta,options,runs,shots}=data;
  assert.deepEqual(pair().meta,meta);
  assert.deepEqual(options,{width:h*16/9,height:h,...config});
  assert.ok(Number.isFinite(data.compileMs)&&data.compileMs>0);
  assert.deepEqual(Object.keys(data.pageMs).sort(),Object.keys(meta.pages).sort());
  assert.ok(Object.values(data.pageMs).every(t=>Number.isFinite(t)&&t>0));
  const shared=list=>list.map(({hits,evicted,...row})=>row);
  assert.deepEqual(Object.keys(shots).sort(),Object.keys(meta.pages).sort());
  const hitTicks=[4,6,7,8,9]; // Return to the initial pose, then repeat with new tint.
  for(const [id,list] of Object.entries(shots)){
    assert.deepEqual(list.map(s=>s.key),sequence);
    assert.deepEqual(shared(list),shared(shots.rebuild));
    const levels=[2,0];
    let evicted=0,hits=0;
    for(const [i,row] of list.entries()){
      assert.match(row.rgba,/^[0-9a-f]{64}$/);assert.match(row.hdr,/^[0-9a-f]{64}$/);
      assert.equal(row.ticks,i);
      assert.ok(!row.adapter.fallback);
      if(row.key==='Digit1'||row.key==='Digit2'){
        const badge=row.key==='Digit1'?0:1;
        if(levels[badge]&&id.endsWith('Packed'))evicted++;
        levels[badge]=2-levels[badge];
      }
      if(id.startsWith('reuse')&&hitTicks.includes(i))hits++;
      assert.deepEqual(row.levels,levels);
      assert.equal(row.evicted,evicted);
      assert.equal(row.hits,hits);
      assert.equal(row.faces,1718+780*(row.levels[0]===2)+936*(row.levels[1]===2));
    }
    for(const k of ['hdr','rgba']){
      // Four detail combinations in each of three different appearances.
      assert.equal(new Set(list.map(row=>row[k])).size,12);
      for(const [a,b] of [[0,4],[5,9],[10,14],[0,15]])assert.equal(list[a][k],list[b][k]);
    }
  }
  assert.deepEqual(runs.map(r=>r.id),[0,1,1,0,1,0,0,1].map(i=>variants[i]));
  const groups={},byKey={},timings=new Set(),sample=runs[0].groups[0];
  for(const [i,r] of runs.entries()){
    const round=i>>2;
    assert.equal(r.round,round);assert.deepEqual(r.groups.map(s=>s.n),(round+i)%2?[1,8]:[8,1]);
    assert.equal(r.groups[0].firstFrameMs,r.groups[1].firstFrameMs);
    for(const [j,g] of r.groups.entries()){
      const {rows,states,start,end,adapter,n,bytes,wasm,browser,host,cache,peakGeometry}=g;
      assert.ok(!adapter.fallback&&cache>0&&bytes>0&&host>0&&wasm>0&&Number.isFinite(g.firstFrameMs)&&g.firstFrameMs>0);
      assert.deepEqual(adapter,shots.rebuild[0].adapter);
      assert.equal(browser,sample.browser);
      assert.deepEqual([bytes,wasm],[shots.rebuild[0].bytes,shots.rebuild[0].wasm]);
      assert.equal(rows.length,config.frames/n);
      assert.ok(rows.every(([cpu,wall])=>Number.isFinite(cpu)&&Number.isFinite(wall)&&cpu>=0&&wall>=cpu&&wall>0));
      const timing=digest(JSON.stringify(rows));
      assert.ok(!timings.has(timing),'duplicate timing group');timings.add(timing);
      assert.equal(states.length,rows.length);
      assert.equal(states.at(-1),end.hash);
      assert.equal(start.ticks,config.warmup+j*(config.warmup+config.frames));
      for(const k of ['ticks','frames','builds'])assert.equal(end[k]-start[k],config.frames);
      assert.equal(end.partitions-start.partitions,r.id==='rebuild'?config.frames:0);
      assert.equal(end.hits-start.hits,r.id==='reuse'?config.frames:0);
      assert.equal(g.plans>0,r.id==='reuse');
      assert.ok(Number.isInteger(g.plans)&&g.plans>=0&&g.plans<=2**21);
      const uploads=end.uploaded-start.uploaded,evictions=end.evicted-start.evicted;
      assert.ok(uploads>0);
      assert.equal(evictions,config.frames/2);
      const trace={states,adapter,bytes,wasm,browser,host,cache,peakGeometry,
        startHash:start.hash,startFrames:start.frames,uploads,evictions};
      const key=n+'-'+j;
      groups[key]??=trace;
      assert.deepEqual(trace,groups[key]);
      (byKey[r.id]??=[]).push(g);
    }
  }
  // ABBA/BAAB visits reverse batch order. Compare equal tick ranges,
  // including each 8th state in the independently timed single-frame run.
  for(const j of [0,1]){
    const single=groups['1-'+j];
    assert.deepEqual(groups['8-'+j],{...single,states:single.states.filter((_,i)=>i%8===7)});
  }
  const out={height:h,compileMs:data.compileMs,pageMs:data.pageMs,
    timing:{module:'complete Wasm',workload:'four warmed layouts, alternating detail each tick',
      latency:'input to queue completion (ms)',submit:'input to CPU submission (ms)',
      fps:'eight frames per queue wait',indexedUploadBytesPerGroup:groups['1-0'].uploads,
      indexedEvictionsPerGroup:groups['1-0'].evictions,framesPerGroup:config.frames},
    replay:{separateSequence:true,framesPerPage:sequence.length,pages:Object.keys(shots),reuseHitTicks:hitTicks}};
  for(const id of variants){
    const g=byKey[id],one=g.filter(x=>x.n===1),all=g.filter(x=>x.n===8);
    const fps=groups=>1000*config.frames*groups.length/groups.flatMap(g=>g.rows).reduce((n,r)=>n+r[1],0);
    const {bytes,wasm,host,cache,plans}=one[0];
    assert.ok(g.every(x=>x.plans===plans));
    const wall=one.flatMap(g=>g.rows.map(r=>r[1]));
    // Player entry to first completed frame. Each round opens one new
    // browser, then three further pages in the same browser.
    const startups=one.map(x=>x.firstFrameMs);
    const firstPageMs=runs.find((r,i)=>i%4===0&&r.id===id).groups[0].firstFrameMs;
    const laterPageMs=runs.filter((r,i)=>i%4!==0&&r.id===id).map(r=>r.groups[0].firstFrameMs);
    out[id]={latency:{...stats(wall),p99Rank:Math.ceil(wall.length*.99),max:Math.max(...wall)},
      submit:stats(one.flatMap(g=>g.rows.map(r=>r[0]))),
      fps:fps(all),rounds:[fps(all.slice(0,2)),fps(all.slice(2))],
      startup:{n:startups.length,median:stats(startups).median,firstPageMs,laterPageMs,
        laterMedianMs:laterPageMs.toSorted((a,b)=>a-b)[1]},
      // Batch-end counts, not peak process memory. Plans and active cache
      // can share the current layout's triangle order.
      bytes,wasm,host,cache,plans};
  }
  return out;
}
for(const h of [1080,2160]){
  const path=join(folder,'mirror-'+h+'.json'),run=action==='run';
  if(run)mkdirSync(folder,{recursive:true});
  const data=run?await measure(h):JSON.parse(readFileSync(path));
  const result=report(data,h);
  if(run)writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  console.log(JSON.stringify(result));
}
