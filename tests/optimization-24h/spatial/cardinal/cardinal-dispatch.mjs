import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {webPage} from '../../../../src/web.mjs';
import {compile as reference} from '../../../../src/compile.mjs';
import {launch} from '../../../../src/chrome.mjs';
import {source,cases,check,measure,lanes} from '../../../oriented-contact-cases.mjs';
import {sha} from '../harness.mjs';
import {trial,candidate,project} from './cardinal-source.mjs';
// Every copy still evaluates the complete relationship. Geometry, precision,
// and response fields are identical; only the number of copies increases.
const copies=256,count=201*copies;
const program=source.replace('on tick(dt){','observe perf\noutput elapsed:f32=0.0\non tick(dt){\n elapsed=perf.tick_gpu_ms')
  .replace('storage observed:[vec4;201]','storage observed:[vec4;'+count+']')
  .replaceAll('if index<','if index%201<');
const rows=cases(),pages=[],out={project,utc:new Date(),node:process.version,source:sha(program),dispatchWords:count*4,copies,frames:rows.length/lanes,lanes,variants:[],batches:[]};
const dir=mkdtempSync(join(tmpdir(),'wl-plane-dispatch-'));
const rounds=24;
const med=a=>{const s=a.slice().sort((x,y)=>x-y);return (s[(a.length-1)>>1]+s[a.length>>1])/2;};
let chrome;
try{
  chrome=await launch({width:320,height:180,developer:false});
  for(const compiler of [reference,candidate]){
    const w=trial(compiler,true,program),file=join(dir,'case'+pages.length+'.html');
    writeFileSync(file,webPage(w.c));
    const page=await chrome.page(pathToFileURL(file).href+'?manual=1&size=320x180');
    pages.push(page);await page.ready();
    const info=await page.ev('wl.renderer.info');
    assert.equal(info.fallback,false);
    assert.ok(await page.ev("wl.renderer.device.features.has('timestamp-query')"));
    out.variants.push({info,job:sha(w.c.meta.compute.jobs[0].code)});
  }
  const measurePass=async p=>p.ev(`(async()=>{
    const d=wl.renderer.device,g=wl.world.compute;
    g.stats.tickGpuMs=-1;
    g.tick(1/60);
    await d.queue.onSubmittedWorkDone();
    for(let n=0;n<30&&g.stats.tickGpuMs<0;n++)await new Promise(resolve=>setTimeout(resolve,0));
    return g.stats.tickGpuMs;
  })()`);
  for(let frame=0;frame<out.frames;frame++){
    const batch=rows.slice(frame*lanes,(frame+1)*lanes),data=batch.flatMap(row=>row.data.flat());
    const raw=[[],[]],hashes=[];
    for(const page of pages){
      await page.ev('wl.world.compute.write("poses",'+JSON.stringify(data)+');0');
      for(let k=0;k<4;k++)assert.ok(await measurePass(page)>=0);
      const bits=await page.ev('wl.world.compute.read("observed",0,201).then(a=>Array.from(new Uint32Array(a.buffer,a.byteOffset,a.length)))');
      const result=new Float32Array(new Uint32Array(bits).buffer),report=measure();
      hashes.push(sha(Buffer.from(result.buffer)));
      for(const [i,row] of batch.entries()){
        const v=[0,1,2].flatMap(k=>Array.from(result.slice(4*(k*lanes+i),4*(k*lanes+i+1))));
        check(report,row,v);
      }
    }
    assert.equal(hashes[0],hashes[1]);
    for(let r=0;r<rounds;r++)for(const j of r%4===0||r%4===3?[1,0]:[0,1]){
      const v=await measurePass(pages[j]);assert.ok(v>=0);raw[j].push(v);
    }
    const ns=raw.map(arr=>med(arr)*1e6/count);
    const paired=raw[0].map((x,i)=>x/raw[1][i]);
    const ratio=med(paired);
    out.batches.push({frame,hashes,ms:raw,ns,ratio});
    console.error(frame,ns.map(v=>v.toFixed(1)).join('/'),ratio.toFixed(3));
  }
  for(const [j,p] of pages.entries()){
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);assert.deepEqual(p.errors(),[]);
    out.variants[j].stats=await p.ev('wl.world.compute.stats');
  }
  console.log(JSON.stringify(out));
}finally{
  for(const p of pages)await p.close();
  await chrome?.close();
  rmSync(dir,{recursive:true,force:true});
}
