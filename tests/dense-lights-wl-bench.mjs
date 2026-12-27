import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {ROOT,overlay} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {webPage} from '../src/web.mjs';
import {lightClusters,fillLightClusters} from '../runtime/cinema.js';
import {diff,stats,launch} from './browser.mjs';

const cfg={w:256,h:144,warmup:8,frames:36,batch:3,rounds:2,contact:0};
const times=a=>{
  if(!a.length)return null;
  const sorted=a.slice().sort((x,y)=>x-y);
  return {n:a.length,median:sorted[a.length>>1],p95:sorted[Math.ceil(.95*a.length)-1]};
};
// Test-only reference. Keep every other pass, the author program, source
// uploads, BRDF, light order and output encoding equal. Skip CPU clustering
// as well to give the exhaustive path a fair submission-cost comparison.
function exhaustive(html){
  const a=html.indexOf('    if(Q.flags.z>0.0){'),b=html.indexOf('  if(Q.flags.w>0.0){',a);
  assert.ok(a>0&&b>a&&html.includes('    binLights(F);'));
  return (html.slice(0,a)+`
    for(var id=0u;id<u32(Q.flags.z);id++){
      c+=incident(extra[id],world,n,z,albedo,false);
    }
  }
`+html.slice(b)).replace('    binLights(F);','');
}
function binCPU(c){
  const p=instantiate(c);p.init();
  const {count,addr}=c.meta.cinemaLights,grid=lightClusters(cfg.w,cfg.h),metrics={},ms=[];
  for(let i=0;i<140;i++){
    p.tick();p.view(0,cfg.w,cfg.h);
    const F=p.f32.subarray(c.meta.layout.frame.addr>>2);
    const lamps=p.f32.subarray(addr>>2,(addr>>2)+p.i32[count>>2]*8);
    const t0=performance.now();
    fillLightClusters(grid,F,lamps,metrics);
    if(i>=40)ms.push(performance.now()-t0);
  }
  return {milliseconds:times(ms),metrics};
}
async function measure({warmup,frames,batch}){
  const {renderer:r}=wl,q=r.device.queue;
  const cpu=[];
  for(let i=0;i<warmup;i++){wl.step(1);wl.frame(0);}
  await q.onSubmittedWorkDone();
  await new Promise(ok=>setTimeout(ok,0));
  const cursor=r.gpuTimes.length;
  const begin=performance.now();
  for(let i=0;i<frames;i++){
    const t=performance.now();
    wl.step(1);wl.frame(0);cpu.push(performance.now()-t);
    if((i+1)%batch===0)await q.onSubmittedWorkDone();
  }
  const wall=(performance.now()-begin)/frames;
  await new Promise(ok=>setTimeout(ok,0));
  return {wall,cpu,gpu:r.gpuTimes.slice(cursor),stats:wl.world.cinema.stats,
    hash:wl.hash(),errors:r.errors,trap:wl.trap,adapter:r.info};
}

const result={cfg,scope:'Matched WL. Milliseconds per frame with queue completion every 3 frames, including all render passes. Contact shadows disabled.',cases:[]};
const folder=mkdtempSync(join(tmpdir(),'wl-light-bench-'));
let b;
try{
  for(const name of ['light-field','dense-lights']){
    const file=join(ROOT,'acceptance/07',name+'.wl');
    const c=compile(file,{portable:true,readFile:overlay({[file]:s=>s.replace('contact:1.0','contact:0.0')})});
    const html=webPage(c),variants={exhaustive:exhaustive(html),clustered:html};
    const report={name,binCPU:binCPU(c),runs:[]};result.cases.push(report);
    if(process.argv.includes('--cpu'))continue;
    b??=await launch({width:cfg.w,height:cfg.h,developer:false});
    for(let round=0;round<cfg.rounds;round++){
      const order=Object.keys(variants);if(round%2)order.reverse();
      let image,hash;
      for(const mode of order){
        const path=join(folder,name+'-'+mode+'.html');
        writeFileSync(path,variants[mode]);
        const p=await b.page(pathToFileURL(path).href+'?manual=1&size='+cfg.w+'x'+cfg.h);
        try{
          await p.ready();
          const {wall,cpu,gpu,stats:info,errors,trap,hash:h,adapter}=await p.ev('('+measure.toString()+')('+JSON.stringify(cfg)+')',90000);
          assert.equal(trap,null);assert.deepEqual([...p.errors(),...errors],[]);
          assert.equal(info.extraLights,name==='light-field'?4096:193);
          if(mode==='clustered')assert.ok(info.peakCandidates>48&&info.droppedEntries===0);
          result.adapter??=adapter;
          hash??=h;assert.equal(h,hash);
          const entry={round:round+1,mode,wall,submit:times(cpu),gpu:times(gpu),info,hash};
          await p.settle();
          const pixels=await p.pixels();assert.ok(stats(pixels).std>6);
          if(image){entry.delta=diff(image,pixels);assert.equal(entry.delta.max,0);}
          image=pixels;
          report.runs.push(entry);
        }finally{await p.close();}
      }
    }
  }
  console.log(JSON.stringify(result,null,2));
}finally{await b?.close();rmSync(folder,{recursive:true,force:true});}
