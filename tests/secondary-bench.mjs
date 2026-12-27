// Fixed-resolution hardware comparison, including every scene and BVH update.
// Run without other GPU tests: node tests/secondary-bench.mjs > evidence/secondary-cost.json
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {cpus,tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';

const width=640,height=360;
const report={cpu:cpus()[0].model,width,height,warmup:12,frames:60,rounds:2,
  scope:'WL -O0 vs default. Moving emitter or card, fixed native size. CPU update to GPU completion, ms, single frames or 4-frame batches. No presentation or readback in timing. No external engine.',scenes:{}};
const dir=mkdtempSync(join(tmpdir(),'wl-secondary-'));
async function measure(relay,round,count,warmup){
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};
  const {adapter}=wl.world.metrics();
  check(adapter.fallback===false&&!/swiftshader|llvmpipe/i.test(JSON.stringify(adapter)),'need hardware');
  const canvas=document.querySelector('canvas');
  check(canvas.width===640&&canvas.height===360&&wl.renderScale===1,'size');
  const queue=wl.renderer.device.queue;
  const draw=i=>{
    const phase=i*.17;
    wl.io.write(relay?{shift:2+1.9*Math.sin(phase),cameraX:.15*Math.cos(phase)}:
      {gain:.8+.18*Math.sin(phase),shift:.2*Math.cos(phase)});
    check(!wl.step(1)&&wl.frame(0),'frame skipped');
  };
  const images=[];
  for(const i of [0,9,24,43,55]){
    draw(i);
    const rgba=await wl.pixels();
    check(rgba.length===640*360*4,'image size');
    images.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',rgba)),v=>v.toString(16).padStart(2,'0')).join(''));
  }
  const results={};
  for(const size of round?[4,1]:[1,4]){
    for(let i=-warmup;i<0;i++)draw(i);
    await queue.onSubmittedWorkDone();
    const samples=[],submissions=[];
    const initial=wl.world.cinema.stats.rayBuilds;
    for(let i=0;i<count;i+=size){
      const start=performance.now();
      for(let j=0;j<size;j++)draw(i+j);
      const sent=performance.now();
      await queue.onSubmittedWorkDone();
      samples.push((performance.now()-start)/size);
      submissions.push((sent-start)/size);
    }
    const builds=wl.world.cinema.stats.rayBuilds-initial;
    check(builds===count,'unexpected hierarchy reuse');
    results[size]={samples,submissions,builds};
  }
  check(!wl.trap&&!wl.lost&&!wl.renderer.errors.length,'render failed');
  return {adapter,browser:navigator.userAgent,firstFrameMs:wl.firstFrameMs,images,results,
    triangles:wl.world.cinema.stats.rayTriangles,gpuKnownBytes:wl.world.metrics().gpuKnownBytes};
}
function quantiles(list){
  const t=list.slice().sort((a,b)=>a-b),m=t.length/2;
  return {n:t.length,median:(t[m-1]+t[m])/2,p95:t[Math.ceil(.95*t.length)-1],p99:t[Math.ceil(.99*t.length)-1]};
}
let browser;
try{
  browser=await launch({width,height,developer:false});
  for(const name of ['relay-indirect','surface-reflection']){
    const runs=[];
    for(let round=0;round<report.rounds;round++)for(const opt of round?[true,false]:[false,true]){
      const c=compile(join(ROOT,'acceptance/07',name+'.wl'),{opt,portable:true});
      const file=join(dir,name+'-'+round+'-'+opt+'.html');
      writeFileSync(file,webPage(c));
      const p=await browser.page(pathToFileURL(file).href+'?size=640x360&manual=1&quality=native');
      try{
        await p.ready(45000);await p.settle();
        const r=await p.ev('('+measure.toString()+')('+(name==='relay-indirect')+','+round+','+report.frames+','+report.warmup+')',90000);
        assert.deepEqual(p.errors(),[]);
        assert.equal(r.triangles,name==='relay-indirect'?26:4);
        assert.ok(new Set(r.images).size>1);
        if(runs.length){
          assert.deepEqual(r.images,runs[0].images);
          assert.deepEqual(r.adapter,runs[0].adapter);
        }
        runs.push({round,opt,compileMs:c.ms.total,...r});
      }finally{await p.close();}
    }
    const summarize=opt=>Object.fromEntries([1,4].map(size=>[size,quantiles(runs.filter(r=>r.opt===opt).flatMap(r=>r.results[size].samples))]));
    report.scenes[name]={reference:summarize(false),optimized:summarize(true),runs};
  }
  console.log(JSON.stringify(report,null,2));
}finally{await browser?.close();rmSync(dir,{recursive:true,force:true});}
