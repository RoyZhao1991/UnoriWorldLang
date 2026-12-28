// Exercise the real production bundle without shared-shading adapters.
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {compile} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {webPage} from '../../src/web.mjs';
import {ROOT,overlay} from '../util.mjs';
import {launch} from '../browser.mjs';
import {digest} from '../scatter-beam.mjs';

const path=join(ROOT,'tests/mesh-relief/main.wl');
const source=readFileSync(path,'utf8');
const [mode='check',out=join(ROOT,'evidence/relief-cost/production.json')]=process.argv.slice(2);
assert.ok(['check','record','audit'].includes(mode));
const replay=mode==='audit',rows=replay?JSON.parse(readFileSync(out)):[];
const dir=replay?null:mkdtempSync(join(tmpdir(),'wl-production-'));
let browser,count=0;
try{
  if(!replay)browser=await launch({width:640,height:360,developer:false});
  for(const [adaptive,observed,release] of [[false,false,false],[false,true,false],
    [true,false,false],[true,true,false],[false,true,true]]){
    const text=source.replace('universe {adaptive:false}',
      'universe {adaptive:'+adaptive+'}'+(observed?
        '\nobserve perf\noutput measured:f32=-1.0\noutput ticks:i32=0':''))
      .replace('on tick(dt){','on tick(dt){'+(observed?'\n measured=perf.render_gpu_ms\n ticks+=1':''));
    const c=compile(path,{release,portable:true,verify:validate,readFile:overlay({[path]:text})});
    assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok);
    assert.equal(!!c.meta.observe,observed);
    assert.equal(c.meta.universe.adaptive,adaptive);
    const html=webPage(c);
    const header={adaptive,observed,release,source:digest(text),wasm:digest(c.wasm),page:digest(html)};
    if(!replay)rows.push({...header,...await exercise(html,[+adaptive,+observed,+release].join('-'),release)});
    const {result,errors,agent,...identity}=rows[count++];
    assert.deepEqual(identity,header);
    assert.deepEqual(errors,[]);
    assert.match(agent,/Chrome\//);
    if(release){
      assert.ok(result.gpu>=0&&Number.isFinite(result.gpu)&&result.frames>=6);
      assert.equal(result.api,'undefined');
      assert.equal(result.passes,0);
    }else{
      assert.deepEqual(result,{interval:adaptive||observed?1:64,delta:adaptive||observed?64:1,
        elapsed:1,forced:1,queries:true,passes:0,trap:null,lost:0,errors:[]});
    }
    console.log({adaptive,observed,release,...result});
  }
  assert.equal(rows.length,count);
  if(mode==='record')writeFileSync(out,JSON.stringify(rows,null,2)+'\n',{flag:'wx'});
}finally{
  try{await browser?.close();}
  finally{if(dir)rmSync(dir,{recursive:true,force:true});}
}

async function exercise(html,name,release){
  const file=join(dir,name+'.html');
  writeFileSync(file,html);
  const url=pathToFileURL(file).href+'?size=640x360'+(release?'':'&manual=1');
  const page=await browser.page(url);
  try{
    await page.ready();
    const agent=await page.ev('navigator.userAgent');
    let result;
    if(release){
      assert.ok(await page.until('wl.io.read().ticks>=6&&wl.io.read().measured>=0'));
      const [gpu,frames,api,passes]=await page.ev('[wl.io.read().measured,wl.io.read().ticks,typeof wl.frame,wl.world.cinema.stats.passes]');
      result={gpu,frames,api,passes};
    }else{
      result=await page.ev(`(async()=>{
        const r=wl.renderer,wait=async()=>{
          await r.device.queue.onSubmittedWorkDone();
          await new Promise(resolve=>setTimeout(resolve,0));
        };
        await wait();
        const before=r.gpuTimes.length;
        for(let i=0;i<64;i++){
          wl.step(1);wl.frame(0);await wait();
        }
        const delta=r.gpuTimes.length-before;
        await wl.pixels();await wait();
        const afterCapture=r.gpuTimes.length;
        const elapsed=afterCapture-before-delta;
        const interval=r.gpuSampleInterval;
        r.gpuSampleInterval=1;
        wl.step(1);wl.frame(0);await wait();
        return {interval,delta,elapsed,forced:r.gpuTimes.length-afterCapture,
          queries:r.device.features.has('timestamp-query'),passes:wl.world.cinema.stats.passes,
          trap:wl.trap,lost:wl.lost,errors:r.errors};
      })()`,60000);
    }
    return {result,agent,errors:page.errors()};
  }finally{await page.close();}
}
