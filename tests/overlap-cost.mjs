// Compare the opt-in overlap rule against strict nesting only where both
// describe exactly the same optical path. Measure a crossed pair separately.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {linearFrame} from './ray-linear.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
const source=readFileSync(new URL('../acceptance/07/mirror-overlap.wl',import.meta.url),'utf8');
const strict=mode=>mode==='strict'||mode==='disjoint';
const separated=mode=>mode==='apart'||mode==='disjoint';
const scene=mode=>strict(mode)?source.replace('rayOverlap:true','rayOverlap:false'):source;
const labels=['strict','nested','disjoint','apart','crossed','crossed','apart','disjoint','nested','strict'];
const cfg={width:320,height:180,warmup:12,frames:80,program:digest(source),forcedRedraw:true};
function collect(samples){
  const a=samples.toSorted((a,b)=>a-b),n=a.length;
  const p=q=>a[Math.ceil(n*q)-1];
  return {n,median:(a[n/2-1]+a[n/2])/2,p95:p(.95),p99:p(.99),above60Hz:a.filter(x=>x>1000/60).length};
}
const validate=r=>{
  assert.deepEqual(r.config,cfg);
  assert.deepEqual(r.runs.map(a=>a.mode),labels);
  const first=r.runs[0],apart=r.runs[2],cross=r.runs[4];
  const results={};
  for(const a of r.runs){
    assert.equal(a.source,digest(scene(a.mode)));
    assert.equal(a.adapter.fallback,false);
    assert.deepEqual(a.adapter,first.adapter);
    assert.equal(a.bytes,first.bytes);
    assert.equal(a.samples.length,cfg.frames);
    assert.ok(a.samples.every(x=>Number.isFinite(x)&&x>0));
    for(const k of ['rgba','linear']){
      assert.match(a[k],/^[a-f0-9]{64}$/);
      assert.equal(a[k],a.mode==='crossed'?cross[k]:separated(a.mode)?apart[k]:first[k]);
      assert.equal(new Set([first[k],apart[k],cross[k]]).size,3);
    }
  }
  for(const mode of new Set(labels))
    results[mode]=collect(r.runs.filter(r=>r.mode===mode).flatMap(r=>r.samples));
  return results;
};
if(process.argv.includes('--check')){
  const r=JSON.parse(readFileSync(new URL('../evidence/overlap/cost.json',import.meta.url)));
  assert.deepEqual(validate(r),r.results);
  console.log(JSON.stringify(r.results));
}else{
  const clean=[],runs=[];
  try{
    const run=await harness({after:fn=>clean.unshift(fn)});
    for(const mode of labels){
      await run({source:scene(mode)},async p=>{
        await p.settle();
        const steps=mode==='crossed'?0:separated(mode)?2:1;
        for(let j=0;j<steps;j++){
          await p.key('ArrowRight',true);await p.key('ArrowRight',false);
          await p.ev('wl.step(1)');
        }
        const record=await p.ev(`(async()=>{
          const m=wl.world.metrics(),q=wl.renderer.device.queue,samples=[];
          for(let i=-${cfg.warmup};i<${cfg.frames};i++){
            const start=performance.now();
            if(wl.step(1))throw Error('tick');
            wl.renderer.redraw();
            if(!wl.frame(0))throw Error('draw');
            await q.onSubmittedWorkDone();
            if(i>=0)samples.push(performance.now()-start);
          }
          if(wl.trap||wl.lost||wl.renderer.errors.length||wl.renderScale!==1||
            wl.world.cinema.stats.rayTriangles!==28)throw Error('unexpected frame');
          return {samples,adapter:m.adapter,bytes:m.gpuKnownBytes,firstFrameMs:wl.firstFrameMs};
        })()`);
        const frame=await linearFrame(p,[0,0,cfg.width,cfg.height]);
        runs.push({mode,source:digest(scene(mode)),rgba:digest(frame.rgba),
          linear:digest(new Float32Array(frame.hdr)),...record});
      });
    }
  }finally{for(const f of clean)await f();}
  const report={config:cfg,runs};
  console.log(JSON.stringify({...report,results:validate(report)},null,2));
}
