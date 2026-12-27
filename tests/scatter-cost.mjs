// Same source, same sample count. Uniform changes the placement of
// quadrature nodes. Checked and focused must match all captured bytes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {beamPages,openPages} from './scatter-beam.mjs';

const width=Number(process.argv[2]),height=width*9/16;
assert.ok([320,1280,1920,3840].includes(width));
const work=process.argv.includes('--lantern');
const file=work?'examples/lantern/main.wl':'acceptance/07/mirror-scatter.wl';
const {pages,info,compileMs}=beamPages(undefined,file);
const fast=process.argv.includes('--fast');
const bounded=process.argv.includes('--bounded');
const stream=process.argv.includes('--stream');
assert.ok(!(fast&&bounded)&&(!stream||bounded));
if(!bounded)delete info.builds.bounded;
if(!fast)delete info.builds.fast;
const order=bounded?['focused','bounded','bounded','focused']:fast?['focused','fast','fast','focused']:work?['checked','focused','focused','checked']:
  ['uniform','checked','focused','focused','checked','uniform'];
const config={width,height,warmup:8,frames:40,work,order,info};
if(stream)config.batch=8;
function stats(values){
  const a=values.toSorted((x,y)=>x-y),n=a.length;
  assert.ok(n>0&&a.every(x=>Number.isFinite(x)&&x>=0));
  return {n,median:(a[(n-1)>>1]+a[n>>1])/2,p95:a[Math.ceil(n*.95)-1],p99:a[Math.ceil(n*.99)-1]};
}
function summarize(runs){
  assert.deepEqual(runs.map(r=>r.key),order);
  const first=runs[0],summary={};
  for(const r of runs){
    assert.equal(r.adapter.fallback,false);
    assert.ok(r.bytes>0&&r.firstFrameMs>0&&r.triangles>0);
    for(const key of ['bytes','adapter','browser','triangles'])assert.deepEqual(r[key],first[key]);
    assert.equal(r.rows.length*(config.batch??1),config.frames);
    for(const [a,b] of r.rows)assert.ok(a>=0&&b>=a&&b>0);
    assert.equal(r.replay.length,work?4:5);
    assert.ok(new Set(r.replay.map(f=>f.hdr)).size>=4);
    for(const f of r.replay)for(const k of ['hdr','rgba'])assert.match(f[k],/^[a-f0-9]{64}$/);
    const peer=runs.find(other=>(other.key==='uniform')===(r.key==='uniform'));
    assert.deepEqual(r.replay,peer.replay);
  }
  for(const k of new Set(order)){
    const rows=runs.filter(r=>r.key===k).flatMap(r=>r.rows);
    if(stream){
      // Keep the original batch durations in rows. Quantiles below
      // describe per-frame cost within a batch, never input latency.
      const total=rows.reduce((s,r)=>s+r[1],0);
      summary[k]={submitPerFrame:stats(rows.map(r=>r[0]/config.batch)),
        completePerFrame:stats(rows.map(r=>r[1]/config.batch)),
        framesPerSecond:1000*config.batch*rows.length/total};
    }else{
      summary[k]={submit:stats(rows.map(r=>r[0])),complete:stats(rows.map(r=>r[1])),
        missed:rows.filter(r=>r[1]>1000/60).length};
    }
  }
  return summary;
}
async function timing({warmup,frames,work,width,height}){
  const c=wl.world.cinema,q=wl.renderer.device.queue,rows=[];
  const start=c.stats.frames;
  for(let i=-warmup;i<frames;i++){
    const t=performance.now();
    if(wl.step(1))throw Error('step');
    if(!work)wl.renderer.redraw();
    if(!wl.frame(0))throw Error('draw');
    const sent=performance.now();
    await q.onSubmittedWorkDone();
    const end=performance.now();
    if(i>=0)rows.push([sent-t,end-t]);
  }
  const canvas=document.querySelector('canvas');
  if(canvas.width!==width||canvas.height!==height||wl.renderScale!==1||wl.lost||wl.trap||
     wl.renderer.errors.length||c.stats.frames-start!==warmup+frames)throw Error('incomplete frame');
  const m=wl.world.metrics();
  return {rows,adapter:m.adapter,browser:navigator.userAgent,bytes:m.gpuKnownBytes,
    firstFrameMs:wl.firstFrameMs,triangles:c.stats.rayTriangles};
}
// Identical inputs and output checks. Wait once per batch to measure
// throughput with multiple submissions in flight.
async function streaming({warmup,frames,batch,work,width,height}){
  const c=wl.world.cinema,q=wl.renderer.device.queue,rows=[];
  const start=c.stats.frames;
  if(warmup%batch||frames%batch)throw Error('partial batch');
  for(let i=-warmup;i<frames;i+=batch){
    const t=performance.now();
    for(let j=0;j<batch;j++){
      if(wl.step(1))throw Error('step');
      if(!work)wl.renderer.redraw();
      if(!wl.frame(0))throw Error('draw');
    }
    const sent=performance.now();
    await q.onSubmittedWorkDone();
    const end=performance.now();
    if(i>=0)rows.push([sent-t,end-t]);
  }
  const canvas=document.querySelector('canvas');
  if(canvas.width!==width||canvas.height!==height||wl.renderScale!==1||wl.lost||wl.trap||
     wl.renderer.errors.length||c.stats.frames-start!==warmup+frames)throw Error('incomplete batch');
  const m=wl.world.metrics();
  return {rows,adapter:m.adapter,browser:navigator.userAgent,bytes:m.gpuKnownBytes,
    firstFrameMs:wl.firstFrameMs,triangles:c.stats.rayTriangles};
}
async function replay(ticks,width,height){
  const hash=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
    x=>x.toString(16).padStart(2,'0')).join('');
  wl.step(ticks);
  const rgba=await wl.pixels(0),c=wl.world.cinema,frames=c.stats.frames;
  if(c.save().patch.taa!==0)throw Error('jitter');
  let copy;
  c.set({taa:.5});
  try{copy=c.snapshot();}finally{c.set({taa:0});}
  const {w,h,image}= (await copy).temporal;
  if(w!==width||h!==height||rgba.length!==width*height*4||image.length!==width*height*8||
    c.stats.frames!==frames||wl.trap||wl.lost||wl.renderer.errors.length)throw Error('unstable readback');
  return {rgba:await hash(rgba),hdr:await hash(image)};
}
if(process.argv.includes('--check')){
  const report=JSON.parse(readFileSync(new URL('../evidence/scatter/'+(stream?'stream-':bounded?'bounded-':fast?'fast-':'')+(work?'lantern':'beam')+'-'+height+'.json',import.meta.url)));
  assert.deepEqual(report.config,config);
  assert.ok(report.compileMs>0);
  assert.deepEqual(summarize(report.runs),report.summary);
  console.log(JSON.stringify(report.summary));
}else{
  const runs=[];
  await openPages(width,pages,async open=>{
    for(const key of order){
      const r=await open(key,async p=>{
        const trace=await p.ev('('+(stream?streaming:timing)+')('+JSON.stringify(config)+')',120000);
        const snapshots=[];
        for(const action of work?[1,13,57,104]:[1,'KeyB','Digit1','Space','Digit2']){
          if(typeof action==='string'){await p.key(action,true);await p.key(action,false);}
          snapshots.push(await p.ev('('+replay+')('+[typeof action==='string'?1:action,width,height].join(',')+')',60000));
        }
        return {key,...trace,replay:snapshots};
      });
      runs.push(r);
      console.error(key,stats(r.rows.map(row=>row[1]/(config.batch??1))));
    }
  });
  console.log(JSON.stringify({config,compileMs,runs,summary:summarize(runs)},null,2));
}
