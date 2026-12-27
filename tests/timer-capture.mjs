// node tests/timer-capture.mjs 1080|2160 --run > fresh.json
// With no --run flag, only reconstruct and check the archived page.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {launch,stats} from './browser.mjs';
import {png} from '../src/image.mjs';
import {pageGate,sha} from './engine-queue.mjs';

const height=Number(process.argv[2]),width=height*16/9;
assert.ok([1080,2160].includes(height));
const run=process.argv[3]==='--run';
assert.ok(run||!process.argv[3]);
Object.assign(process.env,{DENSE:String(height/540),WL_CHROMA:'1'});
for(const k of ['PROFILE','WL_OPT','WL_IDENTITY','WL_TRANSIENT','WL_VARYING','WL_PACK_STATIC','SAMPLES'])delete process.env[k];

// Use the actual page builder in isolation. End the imported module
// before it starts its own server. No edits to the historical driver.
const driver=new URL('./compare-engines.mjs',import.meta.url);
const original=readFileSync(driver,'utf8');
const parts=original.split("if(process.argv.includes('--builds'))");
assert.equal(parts.length,2);
const hook=registerHooks({load(url,context,next){
  return url===driver.href?{format:'module',source:parts[0]+'export {builds,wlGPU,count};',shortCircuit:true}:next(url,context);
}});
const {builds,wlGPU,count}=await import(driver.href);
hook.deregister();
pageGate(builds,height);
const intervals=[64,8,10000000];
const plan=Array.from({length:6},(_,block)=>[0,1,5,2,4,3].map(j=>{
  const i=(j+block)%6;
  return {block,interval:intervals[i%3],traced:i>=3};
})).flat();
const report={width,height,builds,count,script:sha(readFileSync(new URL(import.meta.url))),plan};

async function measure(plan){
  const r=wl.renderer,queue=r.device.queue;
  const original=r.gpuSampleInterval;
  if(original!==64||!r.device.features.has('timestamp-query')||!crossOriginIsolated)throw Error('requires native timestamp queries, default interval 64 and isolated page');
  const pause=()=>new Promise(ok=>setTimeout(ok,8));
  const draw=t=>{wl.io.write({seconds:t});wl.step(1);wl.frame(0);};
  const rows=[];
  const proto=GPUBuffer.prototype,map=proto.mapAsync,read=proto.getMappedRange;
  try{
    r.gpuSampleInterval=10000000;
    for(let i=0;i<60;i++)draw(i*.057);
    await queue.onSubmittedWorkDone();await pause();
    for(const arm of plan){
      // Keep real draw count advancing, so native queries move relative
      // to the 128 timed inputs. Never reset the renderer's private clock.
      r.gpuSampleInterval=10000000;
      for(let i=0;i<13;i++)draw(i*.057);
      await queue.onSubmittedWorkDone();await pause();
      const events=[],pending=new WeakMap(),frames=[];
      let frame=0;
      if(arm.traced){
        // Observe existing 16-byte map requests and the matching range
        // access. Do not wrap promises, add commands or read extra bytes.
        proto.mapAsync=function(...args){
          if(this.size===16&&args[0]===GPUMapMode.READ){
            const e={frame,request:performance.now()};
            pending.set(this,e);events.push(e);
          }
          return map.apply(this,args);
        };
        proto.getMappedRange=function(...args){
          const e=pending.get(this);
          if(e){e.read=performance.now();pending.delete(this);}
          return read.apply(this,args);
        };
      }
      r.gpuSampleInterval=arm.interval;
      const before=r.gpuTimes.length;
      for(frame=1;frame<=128;frame++){
        const start=performance.now();
        draw(frame*.047);
        const posted=performance.now();
        await queue.onSubmittedWorkDone();
        const end=performance.now();
        frames.push([start,posted,end]);
      }
      await pause();
      if(arm.traced){proto.mapAsync=map;proto.getMappedRange=read;}
      rows.push({...arm,frames,events,completed:r.gpuTimes.length-before});
    }
    return {rows,original,info:r.info,errors:r.errors,userAgent:navigator.userAgent,stats:wl.stats()};
  }finally{
    r.gpuSampleInterval=original;proto.mapAsync=map;proto.getMappedRange=read;
  }
}

if(run){
  const b=await launch({width,height,developer:false});
  const srv=createServer((req,res)=>{
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    res.setHeader('Content-Security-Policy',"default-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' data: blob:");
    res.setHeader('content-type','text/html; charset=utf-8');
    res.end(wlGPU);
  });
  try{
    await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));
    const p=await b.page('http://127.0.0.1:'+srv.address().port+'/worldGPU?manual=1&size='+width+'x'+height);
    await p.ready(30000);
    console.error(height,'measuring');
    report.capture=await p.ev('('+measure+')('+JSON.stringify(plan)+')',120000);
    console.error(height,'readbacks',report.capture.rows.map(r=>r.completed).join(','));
    report.images=[];
    for(const t of [.123,1.9,3.87])for(const interval of intervals){
      await p.ev('wl.renderer.gpuSampleInterval='+interval+';for(const seconds of [0,'+t+']){wl.io.write({seconds});wl.step(1);wl.frame(0)};wl.renderer.device.queue.onSubmittedWorkDone()');
      await b.wait(85);
      const image=png(await p.shot());
      assert.deepEqual([image.width,image.height],[width,height]);
      report.images.push({t,interval,rgba:sha(image.rgba),stats:stats(image.rgba)});
    }
    report.errors=[...p.errors(),...await p.ev('wl.renderer.errors')];
    await p.close();
  }finally{await b.close();srv.close();srv.closeAllConnections();}
}
console.log(JSON.stringify(report));
