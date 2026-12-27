// A/B either two geometry partitions or eager vs deferred lighting. Measure without readback.
// Independent replay hashes every RGBA byte at the same simulation steps.
import {join} from 'node:path';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {cpus,tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT} from './util.mjs';
import {launch} from './browser.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
const width=+(process.env.WIDTH??1280),height=width*9/16;
const source='examples/periscope/main.wl',file=join(ROOT,source);
const c=compile(file,{portable:true});
const page=webPage(c);
const lighting=process.argv.includes('--lighting');
let reference;
if(lighting){
  assert.equal(c.meta.rayDeferred,true);
  const decision='if(canDefer&&sheetAlpha<0.0&&all(weight==vec3f(1.0)))';
  const eager=decision.replace('canDefer','false');
  assert.equal(page.split(decision).length,2);
  reference=page.replace(decision,eager);
  assert.equal(reference.replace(eager,decision),page);
}else{
// Restore the original median-only split, leaving all other bytes intact.
const start='      const separateSpans=true;',stop='      const left=flatten(';
const pos=page.indexOf(start),end=page.indexOf(stop,pos);
assert.ok(pos>0&&end>pos&&page.lastIndexOf(start)===pos);
const median=`      const mid=set.length>>1;
      set.sort((a,b)=>a.lo[axis]+a.hi[axis]-b.lo[axis]-b.hi[axis]);
`;
reference=page.slice(0,pos)+median+page.slice(end);
assert.equal(reference.replace(median,()=>page.slice(pos,end)),page);
}
const cfg={width,height,frames:40,warmup:8,triangles:7126};
const report={...cfg,source,sourceSHA256:digest(readFileSync(file)),wasmSHA256:digest(c.wasm),
  host:cpus()[0].model,html:[digest(reference),digest(page)],runs:[],
  lighting,scope:'ms per WL tick plus render and queue fence. No readbacks in timings. Exactly one '+(lighting?'lighting':'partition')+' policy changes, ABBA order. Fresh untimed replay for all states.'};
async function run({width,height,frames,warmup,triangles},round,verify){
  const q=wl.renderer.device.queue,c=wl.world.cinema.stats,canvas=document.querySelector('canvas');
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};
  const {adapter}=wl.world.metrics();
  check(adapter.fallback===false&&!/swiftshader/i.test(JSON.stringify(adapter)),'hardware');
  function step(){check(!wl.step(1)&&wl.frame(0),'frame');}
  let results={};
  for(const size of round?[4,1]:[1,4]){
    for(let i=0;i<warmup;i++)step();
    await q.onSubmittedWorkDone();
    const builds=c.rayBuilds,refits=c.rayReuses,submitted=[],completed=[],hashes=[];
    for(let i=0;i<frames;i+=size){
      const a=performance.now();
      for(let j=0;j<size;j++){
        step();
        if(verify){
          const img=await wl.pixels(0);
          check(img.length===width*height*4,'pixel count');
          const buf=await crypto.subtle.digest('SHA-256',img);
          hashes.push(Array.from(new Uint8Array(buf),x=>x.toString(16).padStart(2,'0')).join(''));
        }
      }
      const b=performance.now();
      await q.onSubmittedWorkDone();
      const z=performance.now();
      if(!verify){submitted.push((b-a)/size);completed.push((z-a)/size);}
    }
    check(c.rayBuilds-builds===frames&&c.rayTriangles===triangles,'wrong geometry '+[c.rayBuilds-builds,c.rayTriangles]);
    check(canvas.width===width&&canvas.height===height&&wl.renderScale===1,'scale');
    results[size]={builds:c.rayBuilds-builds,refits:c.rayReuses-refits,...(verify?{hashes}:{submitted,completed})};
  }
  check(!wl.trap&&!wl.renderer.errors.length&&!wl.lost,'renderer error');
  return {adapter,firstFrameMs:wl.firstFrameMs,browser:navigator.userAgent,bytes:wl.world.metrics().gpuKnownBytes,results};
}
function summary(series){
  const a=series.toSorted((x,y)=>x-y),n=a.length;
  return {n,mean:a.reduce((x,y)=>x+y,0)/n,median:(a[n/2-1]+a[n/2])/2,p95:a[Math.ceil(.95*n)-1],p99:a[Math.ceil(.99*n)-1]};
}
const dir=mkdtempSync(join(tmpdir(),'wl-split-'));
const b=await launch({width,height,developer:false});
try{
  const schedule=[[0,0],[0,1],[1,1],[1,0]];
  for(const verify of [false,true])for(const [round,policy] of verify?schedule.slice(0,2):schedule){
    const file=join(dir,'trial-'+round+'-'+policy+'-'+verify+'.html');
    writeFileSync(file,policy?page:reference);
    const p=await b.page(pathToFileURL(file).href+'?manual=1&quality=native&size='+width+'x'+height);
    try{
      await p.ready(45000);await p.settle();
      const r=await p.ev('('+run.toString()+')('+JSON.stringify(cfg)+','+round+','+verify+')',180000);
      assert.deepEqual(p.errors(),[]);
      if(report.runs.length){
        for(const key of ['adapter','browser','bytes'])assert.deepEqual(r[key],report.runs[0][key]);
      }
      if(verify){
        const h=[...r.results[1].hashes,...r.results[4].hashes];
        assert.equal(new Set(h).size,cfg.frames*2);
        report.frameHashes??=h;
        assert.deepEqual(report.frameHashes,h);
        for(const k of [1,4])assert.equal(r.results[k].refits,report.runs[policy].results[k].refits);
      }else{
        console.error(round,policy,summary(r.results[1].completed),summary(r.results[4].completed));
        if(lighting)for(const batch of [1,4])assert.equal(r.results[batch].refits,cfg.frames);
        report.runs.push({round,policy,...r});
      }
    }finally{await p.close();}
  }
}finally{await b.close();rmSync(dir,{recursive:true,force:true});}
report.summary=[];
for(const policy of [0,1])for(const batch of [1,4]){
  const all=k=>summary(report.runs.filter(r=>r.policy===policy).flatMap(r=>r.results[batch][k]));
  report.summary.push({policy,batch,completed:all('completed'),submitted:all('submitted')});
}
report.measuredUTC=new Date().toISOString();
console.log(JSON.stringify(report,null,2));
