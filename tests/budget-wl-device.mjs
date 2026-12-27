// Same offline build, fixed viewport, no changes to scene code or renderer.
// Capture and compare are separate so reports can be moved between machines.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {deflateSync,inflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch,diff,stats} from './browser.mjs';
import {ROOT} from './util.mjs';
import {reference} from './budget-wl-reference.mjs';

const width=320,height=180,marks=[1,60,1200,12000];
function image(page){
  const a=inflateSync(Buffer.from(page.rgba,'base64'),{maxOutputLength:width*height*4});
  assert.equal(a.length,width*height*4);
  return a;
}
export function compare(a,b){
  for(const r of [a,b]){
    assert.equal(r.version,1);
    assert.match(r.program,/^[0-9a-f]{64}$/);
    assert.equal(r.width,width);assert.equal(r.height,height);
    assert.deepEqual(r.frames.map(f=>f.output.steps),marks);
    for(const f of r.frames){
      const ref=reference(f.output.steps);
      assert.deepEqual(f.output,ref.totals);
      assert.deepEqual(f.position,ref.position);
      assert.deepEqual(f.speed,ref.speed);
      assert.equal(f.replay.max,0);
      assert.ok(stats(image(f)).std>5);
    }
  }
  assert.equal(a.program,b.program,'different builds');
  const differences=a.frames.map((f,i)=>({step:marks[i],...diff(image(f),image(b.frames[i]))}));
  const timings=[a,b].map(r=>r.measurements?summary(r.measurements):null);
  return {labels:[a.label,b.label],adapters:[a.adapter,b.adapter],differences,timings,
    visualPass:differences.every(d=>d.meanAbs<=2&&d.pctOver16<=2),
    physicalDevices:'Requires independent confirmation of the machines used'};
}

// Optional, never part of the image/stability gate. Each sample includes
// one simulation tick, drawing, and waiting for the submitted GPU work.
// There is no pixel readback or browser protocol round-trip inside a sample.
export function summary(rows){
  assert.ok(rows.length>=60&&rows.every(v=>Number.isFinite(v)&&v>=0));
  const ordered=rows.slice().sort((a,b)=>a-b);
  const percentile=q=>ordered[Math.ceil(q*rows.length)-1];
  return {frames:rows.length,medianMs:percentile(.5),p95Ms:percentile(.95),p99Ms:percentile(.99)};
}
async function measure(p,count){
  const rows=[];
  for(let k=-12;k<count;k+=60){
    const n=Math.min(60,count-k);
    const part=await p.ev(`(async()=>{
      const results=[];
      for(let i=0;i<${n};i++){
        const begin=performance.now();
        wl.step(1);wl.frame(0);
        await wl.renderer.device.queue.onSubmittedWorkDone();
        results.push(performance.now()-begin);
      }
      return results;
    })()`,90000);
    rows.push(...part.slice(Math.max(0,-k)));
  }
  assert.equal(rows.length,count);
  assert.deepEqual(await p.ev('wl.io.read()'),reference(12000+12+count).totals);
  return rows;
}
export async function capture(label,exercise=false,frames=0){
  assert.ok(Number.isInteger(frames)&&(frames===0||(frames>=60&&frames<=100000)));
  const dir=mkdtempSync(join(tmpdir(),'wl-budget-'));
  let b;
  const report={version:1,label,width,height,platform:process.platform,arch:process.arch,frames:[]};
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
    for(let repeat=0;repeat<2;repeat++){
      if(repeat){await p.key('KeyR',true);await p.key('KeyR',false);}
      let last=0;
      for(const steps of marks){
        const data=await p.ev('wl.step('+(steps-last)+');({position:wl.state("10.05.position"),speed:wl.state("10.05.speed"),totals:wl.io.read()})');
        last=steps;
        assert.deepEqual(data,reference(steps));
        const pixels=await p.pixels();
        if(repeat){
          const d=diff(image(report.frames[marks.indexOf(steps)]),pixels);
          assert.equal(d.max,0);
          report.frames[marks.indexOf(steps)].replay=d;
        }else{
          const visual=stats(pixels);
          assert.ok(visual.std>5);
          report.frames.push({output:data.totals,position:data.position,speed:data.speed,visual,rgba:deflateSync(pixels).toString('base64')});
        }
      }
    }
    assert.ok(diff(image(report.frames[0]),image(report.frames[1])).pctOver16>5);
    if(frames){
      report.measurements=await measure(p,frames);
      report.timing=summary(report.measurements);
    }
    await finish(p);
    return report;
  }finally{
    try{await b?.close();}
    finally{rmSync(dir,{recursive:true,force:true});}
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,a,b]=process.argv.slice(2);
  if(mode==='compare'&&a&&b){
    const result=compare(...[a,b].map(path=>JSON.parse(readFileSync(path,'utf8'))));
    console.log(JSON.stringify(result,null,2));
    if(!result.visualPass)process.exitCode=1;
  }else if(mode==='capture'&&a){
    console.log(JSON.stringify(await capture(a,b==='--exercise',Number(process.env.FRAMES??0)),null,2));
  }else throw Error('Use capture LABEL [--exercise] or compare FIRST.json SECOND.json');
}
