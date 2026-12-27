// A quality/cost curve, not a speed comparison between equivalent draws.
// Measure the same WL world with explicit sample counts at 320 x 180.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {linearFrame} from './ray-linear.mjs';

const program=readFileSync(new URL('../acceptance/07/mirror-frost.wl',import.meta.url),'utf8');
const sha=b=>createHash('sha256').update(b).digest('hex');
const report={staticRedraw:true,source:sha(program),width:320,height:180,warmup:12,frames:60,
  concurrent:process.env.CONCURRENT??'unspecified',runs:[]};
function sample(a){
  const d=a.toSorted((x,y)=>x-y);
  const percentile=p=>d[Math.ceil(p*d.length)-1];
  return [(d[d.length/2-1]+d[d.length/2])/2,percentile(.95),percentile(.99)];
}
if(process.argv.includes('--check')){
  const data=JSON.parse(readFileSync(new URL('../evidence/frost/cost.json',import.meta.url)));
  assert.equal(data.staticRedraw,true);
  assert.equal(data.source,report.source);
  assert.deepEqual(data.runs.map(r=>r.count),[2,16,64,64,16,2]);
  for(const r of data.runs){
    assert.equal(r.samples.length,report.frames);
    assert.equal(r.adapter.fallback,false);
    assert.ok(r.samples.every(t=>Number.isFinite(t)&&t>0));
    assert.equal(r.program,sha(program.replace('rayRoughSamples:16','rayRoughSamples:'+r.count)));
    assert.equal(r.bytes,data.runs[0].bytes);
  }
  for(const count of [2,16,64]){
    const pair=data.runs.filter(r=>r.count===count);
    assert.equal(pair[0].image,pair[1].image);
    assert.deepEqual(sample(pair.flatMap(r=>r.samples)),data.times[count]);
  }
  console.log(data.times);
}else{
  const cleanup=[];
  const run=await harness({after:fn=>cleanup.unshift(fn)});
  try{
    for(const count of [2,16,64,64,16,2]){
      const source=program.replace('rayRoughSamples:16','rayRoughSamples:'+count);
      await run({source},async p=>{
        await p.settle();
        const r=await p.ev(`(async()=>{
          const m=wl.world.metrics(),queue=wl.renderer.device.queue;
          const samples=[];
          for(let i=-${report.warmup};i<${report.frames};i++){
            const before=performance.now();
            // The unmodified experiment has a stationary chart. Force the
            // same full draw at each budget instead of timing idle frames.
            await wl.step(1);
            wl.renderer.redraw();
            if(!wl.frame(0))throw Error('missing draw');
            await queue.onSubmittedWorkDone();
            if(i>=0)samples.push(performance.now()-before);
          }
          if(wl.lost||wl.trap||wl.renderer.errors.length||wl.renderScale!==1||wl.world.cinema.stats.rayTriangles!==16)throw Error('render mismatch');
          return {samples,adapter:m.adapter,bytes:m.gpuKnownBytes,firstFrameMs:wl.firstFrameMs};
        })()`,120000);
        const image=await linearFrame(p,[0,0,320,180]);
        assert.equal(r.adapter.fallback,false);
        report.runs.push({...r,count,program:sha(source),image:sha(image.rgba)});
      });
    }
    report.times=Object.fromEntries([2,16,64].map(n=>[n,sample(report.runs.filter(r=>r.count===n).flatMap(r=>r.samples))]));
    report.measuredUTC=new Date().toISOString();
    console.log(JSON.stringify(report,null,2));
  }finally{for(const fn of cleanup)await fn();}
}
