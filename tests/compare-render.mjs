// Match camera, simulation and raster size against a clean 0.2.0 checkout.
// Writes one JSON document to stdout. See docs/RENDERING.md.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from '../wl.mjs';
import { launch, diff } from './browser.mjs';
import { FILM, GAME, fuzzInput } from './util.mjs';

const [root, mode] = process.argv.slice(2);
assert.ok(root, 'Provide a separate 0.2 source tree');
const reference = await import(pathToFileURL(resolve(root,'wl.mjs')));
const quick = mode === 'quick', count = quick ? 12 : 48, stride = 2400 / count;
const size = '1920x1080';
const browser = await launch({width:1920,height:1080,flags:['--disable-dawn-features=timestamp_quantization']});
const result = {size,states:count,reference:'00efcb9',measured:new Date().toISOString()};

function inputs(meta, ticks) {
  const seq=Array.from({length:ticks},()=>[]);
  let i=0;
  fuzzInput({meta,key:(k,d)=>seq[i].push(['key',meta.keys[k],d]),
    pointer:(...args)=>seq[i].push(['pointer',...args]),tick:()=>i++},7,ticks);
  return seq;
}
function summarize(samples){
  const a=samples.slice().sort((a,b)=>a-b);
  return {n:a.length,median:a[Math.floor(a.length/2)],p95:a[Math.floor(.95*a.length)]};
}
async function timeFrames(first) {
  const r=wl.renderer;
  const elapsed=[];
  for (let j=0;j<5;j++) {
    const n=r.gpuTimes.length;
    r.redraw();
    if(!wl.frame((first+j)/10)) throw Error('Frame missing');
    await r.device.queue.onSubmittedWorkDone();
    const start=performance.now();
    while(r.gpuTimes.length===n) {
      if (performance.now()-start>2000) throw Error('GPU timestamps unavailable');
      await new Promise(ok=>setTimeout(ok,0));
    }
    if(j) elapsed.push(r.gpuTimes.at(-1));
  }
  return {elapsed,hash:wl.hash(),stats:wl.stats(),trap:wl.trap};
}
try {
  for (const [scene,path] of Object.entries({film:FILM,game:GAME})) {
    const servers=[],pages=[],samples=[[],[]],images=[];
    try {
      for(const start of [reference.serve,serve]) {
        const server=await start(path);
        servers.push(server);
        const p=await browser.page(`${server.url}?manual=1&size=${size}`);
        pages.push(p);await p.ready(45000);
        const adapter=await p.ev('wl.renderer.info');
        assert.equal(adapter.fallback,false);
        result.adapter??=adapter;
        assert.deepEqual(adapter,result.adapter);
        await p.settle();
      }
      const log=scene==='game'?inputs(servers[0].last.meta,2400):null;
      for(let i=0;i<count;i++){
        const step=log?`(()=>{for(const events of ${JSON.stringify(log.slice(i*stride,(i+1)*stride))}){for(const e of events)wl.push(...e); wl.step(1)}})()`:`wl.step(${stride})`;
        for(const p of pages) await p.ev(step);
        const state=[];
        for (const k of i%2?[1,0]:[0,1]){
          const v=await pages[k].ev(`(${timeFrames})(${(i%2)*5})`);
          assert.equal(v.trap,null);
          state[k]=[v.hash,v.stats];
          samples[k].push(...v.elapsed);
        }
        assert.deepEqual(state[0],state[1]);
        if(!quick && i%6===3) images.push({tick:(i+1)*stride,...diff(...await Promise.all(pages.map(p=>p.pixels())))});
      }
      for(const p of pages) assert.deepEqual([...p.errors(),...await p.ev('wl.renderer.errors')],[]);
      const [base,candidate]=samples.map(summarize);
      result[scene]={base,candidate,deltaPct:+(100*(candidate.median/base.median-1)).toFixed(2),images};
      console.error(scene,JSON.stringify({base,candidate,delta:result[scene].deltaPct}));
    } finally {
      for(const p of pages)await p.close();
      for(const s of servers)s.stop();
    }
  }
  console.log(JSON.stringify(result,null,2));
} finally {await browser.close()}
