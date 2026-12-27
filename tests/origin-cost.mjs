// Compare probe budgets only on pairs where the entire image matches.
// Gyre is an independent end-to-end workload with 22 moving meshes.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {ROOT,overlay} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {compileArchive} from './mirror-archive.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {linearFrame} from './ray-linear.mjs';
import {launch} from './browser.mjs';

const sha=a=>createHash('sha256').update(a).digest('hex');
const config={warmup:12,frames:80};
const cases={
  air:{file:'acceptance/07/mirror-volumes.wl',width:320,triangles:28},
  glass:{file:'acceptance/07/mirror-origin.wl',width:320,triangles:28},
  gyre:{file:'examples/gyre/main.wl',width:1280,triangles:3900}
};
function build(name,count){
  const {file,width,triangles}=cases[name];
  const path=join(ROOT,file);
  let code=readFileSync(path,'utf8');
  if(name==='air'&&count)code=code.replace('rayMediumDepth:2','rayMediumDepth:2,rayOriginSolids:2');
  if(name==='glass'&&count===32)code=code.replace('rayOriginSolids:2','rayOriginSolids:32');
  const t=performance.now();
  const c=(process.argv.includes('--check')?compileArchive:compile)(path,{readFile:overlay({[path]:code}),portable:true,verify:validate});
  const compileMs=performance.now()-t;
  assert.ok(c.proof.ok);
  assert.equal(c.meta.cinema.rayOriginSolids??0,count);
  const html=webPage(c),height=width*9/16;
  return {html,compileMs,spec:{name,count,width,height,triangles,source:sha(code),wasm:sha(c.wasm),page:sha(html)}};
}
function stats(a){
  const v=a.toSorted((x,y)=>x-y);
  assert.ok(v.every(x=>Number.isFinite(x)&&x>0));
  const n=v.length;
  return {n,median:(v[n/2-1]+v[n/2])/2,p95:v[Math.ceil(.95*n)-1],p99:v[Math.ceil(.99*n)-1]};
}
const schedule=[['air',0],['air',2],['glass',2],['glass',32],['glass',32],['glass',2],['air',2],['air',0],['gyre',2]];
function summarize(records){
  const groups={},timings={};
  assert.deepEqual(records.map(r=>[r.spec.name,r.spec.count]),schedule);
  for(const r of records){
    const {name,count,triangles}=r.spec;
    const label=name+count;
    assert.deepEqual(r.adapter,records[0].adapter);
    assert.equal(r.adapter.fallback,false);
    assert.ok(r.compileMs>0&&r.firstFrameMs>0&&r.bytes>0);
    assert.equal(r.triangles,triangles);
    assert.equal(r.ms.length,config.frames);
    assert.match(r.display,/^[0-9a-f]{64}$/);
    if(name!=='gyre')assert.match(r.hdr,/^[0-9a-f]{64}$/);
    const ref=groups[name]??=r;
    for(const k of ['bytes','display','hdr'])assert.equal(r[k],ref[k]);
    (timings[label]??=[]).push(...r.ms);
  }
  return Object.fromEntries(Object.entries(timings).map(([k,a])=>[k,stats(a)]));
}
if(process.argv.includes('--check')){
  const data=JSON.parse(readFileSync(join(ROOT,'evidence/origin/cost.json')));
  assert.deepEqual(data.config,config);
  const seen=new Map();
  for(const r of data.runs){
    const {name,count}=r.spec,key=name+count;
    if(!seen.has(key))seen.set(key,build(name,count).spec);
    assert.deepEqual(r.spec,seen.get(key));
  }
  assert.deepEqual(summarize(data.runs),data.times);
  console.log(JSON.stringify(data.times));
}else{
  const dir=mkdtempSync(join(tmpdir(),'wl-origin-')),runs=[];
  let browser,last;
  try{
    for(const [name,count] of schedule){
      const {html,spec,compileMs}=build(name,count);
      const {width,height}=spec;
      if(last!==width){
        if(browser)await browser.close();
        browser=await launch({width,height,developer:false});last=width;
      }
      const f=join(dir,'view'+runs.length+'.html');
      writeFileSync(f,html);
      const p=await browser.page(pathToFileURL(f).href+'?manual=1&quality=native&size='+width+'x'+height);
      try{
        await p.ready(45000);await p.settle();
        const result=await p.ev(`(async()=>{
          const q=wl.renderer.device.queue,ms=[];
          for(let i=-${config.warmup};i<${config.frames};i++){
            const t=performance.now();
            if(wl.step(1))throw Error('step');
            ${name==='gyre'?'':'wl.renderer.redraw();'}
            if(!wl.frame(0))throw Error('draw');
            await q.onSubmittedWorkDone();
            if(i>=0)ms.push(performance.now()-t);
          }
          const canvas=document.querySelector('canvas');
          if(canvas.width!==${width}||canvas.height!==${height}||wl.renderScale!==1||
             wl.trap||wl.lost||wl.renderer.errors.length)throw Error('invalid run');
          const m=wl.world.metrics();
          return {ms,adapter:m.adapter,bytes:m.gpuKnownBytes,firstFrameMs:wl.firstFrameMs,
              triangles:wl.world.cinema.stats.rayTriangles};
        })()`,120000);
        const image=await p.pixels();
        assert.equal(image.length,width*height*4);
        const hdr=name==='gyre'?undefined:sha(new Float32Array((await linearFrame(p,[0,0,width,height],image)).hdr));
        runs.push({spec,compileMs,...result,display:sha(image),hdr});
        assert.deepEqual(p.errors(),[]);
        console.error(name,count,stats(result.ms));
      }finally{await p.close();}
    }
    console.log(JSON.stringify({config,runs,times:summarize(runs)},null,2));
  }finally{if(browser)await browser.close();rmSync(dir,{recursive:true,force:true});}
}
