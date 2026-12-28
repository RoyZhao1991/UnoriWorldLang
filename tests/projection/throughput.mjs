import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {editions} from './editions.mjs';
import {openPages} from '../scatter-beam.mjs';
import {frame} from '../grazing-replay.mjs';

async function sample(n,batch){
  const q=wl.renderer.device.queue,s=wl.world.cinema.stats;
  function draw(){
    if(wl.step(1)||!wl.frame(0)||wl.renderScale!==1||wl.trap||wl.lost)throw Error('invalid draw');
  }
  draw();
  await q.onSubmittedWorkDone();
  const start=s.frames,project=s.projections??0,latency=[],blocks=[];
  for(let i=0;i<n;i++){
    const t=performance.now();
    draw();
    await q.onSubmittedWorkDone();
    latency.push(performance.now()-t);
  }
  for(let i=0;i<2;i++){
    const t=performance.now();
    for(let j=0;j<batch;j++)draw();
    await q.onSubmittedWorkDone();
    blocks.push(performance.now()-t);
  }
  return {latency,blocks,batch,frames:s.frames-start,projections:(s.projections??0)-project,
    grid:[s.projectionSheets,s.projectionX,s.projectionY],extra:s.projectionBytes??0};
}
const [dir,...sizes]=process.argv.slice(2);
const compare=process.env.WL_BRANCHES==='1';
const {pages,info}=compare?await (await import('../branches/build.mjs')).pair():await editions();
const long=process.env.WL_LONG==='1';
if(long)assert.ok(info.field);
for(const w of sizes.map(Number)){
  const n=long?128:w>=3840?6:w>=1920?12:64,batch=n/2,rows=[];
  const schedule=compare?['trace','field','projected']:['trace','projected'];
  for(const order of long?[['projected']]:[schedule,schedule.toReversed()]){
    await openPages(w,pages,async open=>{
      for(const k of order){
        const start=performance.now();
        await open(k,async p=>{
          const readyMs=performance.now()-start;
          const call=(fn,...args)=>p.ev('('+fn+')(...'+JSON.stringify(args)+')',180000);
          const before=await call(frame,0,w);
          const run=await call(sample,n,batch);
          const after=await call(frame,0,w);
          assert.equal(run.frames,2*n);
          assert.equal(run.projections,k==='trace'?0:2*n);
          assert.equal(after.ticks,2*n+1);
          for(const stage of ['before','after']){
            const view=stage==='before'?before:after;
            assert.ok(view.faces===40&&!view.adapter.fallback);
            if(rows.length)assert.equal(view.state,rows[0][stage].state);
          }
          rows.push({k,readyMs,before,run,after});
          console.log(w,k,Math.round(readyMs),after.bytes,(1000*n/(run.blocks[0]+run.blocks[1])).toFixed(3));
        });
      }
    });
  }
  writeFileSync(join(dir,(long?'steady-':'cost-')+w+'.json'),JSON.stringify({info,w,rows},null,2)+'\n');
}
