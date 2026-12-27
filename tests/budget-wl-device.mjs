// Same offline build, fixed viewport, no changes to scene code or renderer.
// Capture and compare are separate so reports can be moved between machines.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir,cpus} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {deflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch,diff,stats} from './browser.mjs';
import {ROOT} from './util.mjs';
import {reference} from './budget-wl-reference.mjs';
import {width,height,marks,warmup,image,summary,compare,audit} from './budget-wl-audit.mjs';
export {summary,compare};

// One simulation tick, drawing and waiting for the submitted GPU work.
// No pixel readback or browser protocol round-trip inside a sample.
async function measure(p,count){
  const rows=[];
  for(let k=-warmup;k<count;k+=60){
    const n=Math.min(60,count-k);
    const part=await p.ev(`(async()=>{
      const results=[];
      for(let i=0;i<${n};i++){
        const begin=performance.now();
        await wl.step(1);
        if(!wl.frame(0))throw Error('10.05 timed frame was not drawn');
        await wl.renderer.device.queue.onSubmittedWorkDone();
        results.push(performance.now()-begin);
      }
      return results;
    })()`,90000);
    rows.push(...part.slice(Math.max(0,-k)));
  }
  assert.equal(rows.length,count);
  return rows;
}
export async function capture(label,exercise=false,frames=0){
  assert.ok(Number.isInteger(frames)&&(frames===0||(frames>=60&&frames<=100000)));
  const dir=mkdtempSync(join(tmpdir(),'wl-budget-'));
  let b;
  const report={version:2,label,width,height,requestedFrames:frames,processor:cpus()[0]?.model,platform:process.platform,arch:process.arch,frames:[]};
  async function scene(id,manual=true){
    const file=join(dir,id+'.html');
    const page=webPage(compile(join(ROOT,'acceptance','10',id+'.wl'),{portable:true}));
    if(id==='10.05')report.program=createHash('sha256').update(page).digest('hex');
    writeFileSync(file,page);
    const p=await b.page(pathToFileURL(file).href+'?size=320x180&quality=native'+(manual?'&manual=1':''));
    await p.ready(40000);
    if(manual)await p.settle();
    return p;
  }
  async function finish(p){
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors,wl.lost]'),[null,[],0]);
    assert.deepEqual(p.errors(),[]);
    await p.close();
  }
  try{
    b=await launch({width,height,developer:false});
    if(exercise){
      const q=await scene('10.02');
      async function apply(pool){
        const output=await q.ev('wl.io.write({pool:'+pool+'});wl.step(1);wl.io.read()');
        const pixels=await q.pixels();
        assert.equal(await q.ev('wl.stats().dynamic'),96+output.built);
        return {output,pixels};
      }
      const idle=await apply(0),busy=await apply(6400);
      const change=diff(idle.pixels,busy.pixels);
      assert.ok(change.pctOver16>1&&busy.output.lit===24&&idle.output.lit===0);
      report.quotas={idle:idle.output,busy:busy.output,change};
      await finish(q);
      const h=await scene('10.03',false);
      await h.ev('wl.io.write({enabled:true,targetMs:1});true');
      assert.ok(await h.until('wl.io.read().level>=1',10000));
      const reduced=await h.ev('[wl.io.read(),wl.stats().dynamic]');
      assert.equal(reduced[0].samples,reduced[1]);
      await h.ev('wl.io.write({enabled:false});true');
      assert.ok(await h.until('wl.io.read().level===0&&wl.stats().dynamic===512'));
      report.adaptation={reduced,restored:await h.ev('wl.io.read()')};
      await finish(h);
    }
    const p=await scene('10.05');
    report.adapter=await p.ev('wl.world.metrics().adapter');
    async function record(delta,step){
      const data=await p.ev(`(async()=>{
        await wl.step(${delta});
        return {position:wl.state("10.05.position"),speed:wl.state("10.05.speed"),totals:wl.io.read()};
      })()`,90000);
      assert.deepEqual(data,reference(step));
      const pixels=await p.pixels();
      const visual=stats(pixels);
      assert.ok(visual.std>5);
      return {output:data.totals,position:data.position,speed:data.speed,visual,rgba:deflateSync(pixels).toString('base64')};
    }
    for(let repeat=0;repeat<2;repeat++){
      if(repeat){await p.key('KeyR',true);await p.key('KeyR',false);}
      let last=0;
      for(const [i,step] of marks.entries()){
        const frame=await record(step-last,step);
        last=step;
        if(repeat){
          const original=report.frames[i];
          original.repeated=frame;
          original.replay=diff(image(original),image(frame));
        }else report.frames.push(frame);
      }
    }
    if(frames){
      // Save the complete world at the last checked frame. After the run,
      // restore that state and re-simulate to the endpoint without timing it.
      const at=marks.at(-1),end=at+warmup+frames;
      await p.ev('wl.world.snapshot().then(s=>{window.__savedWorld=s;})');
      report.measurements=await measure(p,frames);
      report.timing=summary(report.measurements);
      const final=await record(0,end);
      await p.ev('wl.world.restore(window.__savedWorld);delete window.__savedWorld');
      const restored=await record(0,at);
      const replayed=await record(warmup+frames,end);
      report.recovery={warmup,final,restored,replayed};
    }
    audit(report);
    await finish(p);
    return report;
  }finally{
    try{await b?.close();}
    finally{rmSync(dir,{recursive:true,force:true});}
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,a,b]=process.argv.slice(2);
  if((mode==='compare'||mode==='cross')&&a&&b){
    const result=compare(...[a,b].map(path=>JSON.parse(readFileSync(path,'utf8'))));
    console.log(JSON.stringify(result,null,2));
    if(!result.visualPass||(mode==='cross'&&!result.hardwareReview.eligible))process.exitCode=1;
  }else if(mode==='capture'&&a){
    console.log(JSON.stringify(await capture(a,b==='--exercise',Number(process.env.FRAMES??0)),null,2));
  }else throw Error('Use capture LABEL [--exercise] or compare|cross FIRST.json SECOND.json');
}
