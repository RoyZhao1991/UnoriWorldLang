// Hardware-only acquisition. Page instrumentation is confined to validation
// sessions. The measured sessions use untouched engine and browser methods.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {join,resolve,sep} from 'node:path';
import {launch} from './browser.mjs';
import {checks,engines,orders,points,warm,digest} from './pick-engines-model.mjs';

const peerCode=readFileSync(new URL('./pick-engines-peers.mjs',import.meta.url));
const other='<!doctype html><canvas width="320" height="320"></canvas><script type="module">import {setup} from "/peers.mjs";window.setup=setup;</script>';
export const peerSha={module:digest(peerCode),page:digest(other)};
export const versions={three:'0.180.0',babylon:'8.30.0'};

async function prepare(name,overlap){
  const world=name==='world';
  const api=window.pickTest=world?{
    device:wl.renderer.device,read:k=>wl.world.compute.read(k),
    async query(cursor){
      wl.io.write({cursor});
      await wl.step(1);
      return wl.io.read().hit;
    }
  }:await window.setup(name,overlap);
  const errors=api.errors=[];
  api.device.addEventListener('uncapturederror',e=>errors.push(e.error.message));
  const first=Array.from(await api.query([0,0]));
  const {vendor,architecture,isFallbackAdapter}=api.device.adapterInfo;
  return {first,device:{vendor,architecture,isFallbackAdapter,agent:navigator.userAgent}};
}

async function validate(inputs){
  const {query,read}=window.pickTest;
  const data=await read('centers');
  const hash=await crypto.subtle.digest('SHA-256',data);
  const centers=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  const samples=[],restore=[];
  let trace;
  function tap(C,key,record){
    const original=C.prototype[key];
    C.prototype[key]=function(...args){
      if(trace)record(this,args);
      return original.apply(this,args);
    };
    restore.push(()=>{C.prototype[key]=original;});
  }
  tap(GPUComputePassEncoder,'dispatchWorkgroups',(_,a)=>trace.groups.push([a[0],a[1]??1,a[2]??1]));
  tap(GPUCommandEncoder,'copyBufferToBuffer',(_,a)=>trace.copies.push(a[4]));
  tap(GPUBuffer,'mapAsync',(buffer,[mode,offset=0,size])=>trace.maps.push([mode,size??buffer.size-offset]));
  tap(GPUQueue,'submit',(_,a)=>trace.submits.push(a[0].length));
  tap(GPUQueue,'writeBuffer',(_,a)=>{
    const unit=a[2].BYTES_PER_ELEMENT??1;
    trace.writes.push(a[4]===undefined?a[2].byteLength-(a[3]??0)*unit:a[4]*unit);
  });
  try{
    for(const cursor of inputs){
      const record=trace={groups:[],copies:[],maps:[],writes:[],submits:[]};
      const hit=Array.from(await query(cursor));
      trace=null;
      // This extra validation read is after the timed operation and after
      // the instrumentation window. Measurement sessions never call read.
      const ray=Array.from(await read('query'));
      samples.push({hit,ray,...record});
    }
  }finally{for(const reset of restore)reset();}
  return {centers,samples};
}

async function time(inputs,warmup){
  const api=window.pickTest,samples=[];
  const stats=window.wl?.world.compute.stats;
  const dispatches=stats?.dispatches,downloads=stats?.downloaded;
  for(const [i,cursor] of inputs.entries()){
    const start=performance.now();
    const pending=api.query(cursor);
    const returned=performance.now();
    const hit=await pending;
    const complete=performance.now();
    samples.push({hit:Array.from(hit),...(i<warmup?{}:{submit:returned-start,elapsed:complete-start})});
  }
  const counters=stats?{jobs:stats.dispatches-dispatches,bytes:stats.downloaded-downloads}:null;
  return {samples,counters};
}

export async function capture(pages,modules,testing,accept){
  const server=createServer((req,res)=>{
    const key=new URL(req.url,'http://localhost').pathname;
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    res.setHeader('Content-Security-Policy',"default-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' data: blob:");
    const send=(data,t='javascript')=>{
      res.setHeader('Content-Type',(t==='html'?'text/html':'application/javascript')+'; charset=utf-8');
      res.end(data);
    };
    if(key==='/peers.mjs')return send(peerCode);
    if(key==='/other')return send(other,'html');
    if(Object.hasOwn(pages,key.slice(1)))return send(pages[key.slice(1)],'html');
    const file=resolve(modules,'.'+key);
    if(file.startsWith(modules+sep)&&file.endsWith('.js')&&
      (key.startsWith('/three/')||key.startsWith('/@babylonjs/core/'))){
      try{return send(readFileSync(file));}catch{res.writeHead(404);res.end();return;}
    }
    res.writeHead(204);res.end();
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  try{
    const url='http://127.0.0.1:'+server.address().port+'/';
    for(const [round,order] of (testing?[engines,[...engines].reverse()]:orders).entries()){
      const overlap=testing&&round===1;
      const browser=await launch({width:320,height:320,developer:false});
      try{
        for(const name of order){
          console.error(testing?'verify':'time',round,name);
          const start=performance.now();
          const page=await browser.page(url+(name==='world'?(overlap?'overlap':'grid')+'?manual=1&size=320x320':'other'));
          try{
            if(name==='world')await page.ready(30000);
            else assert.ok(await page.until('!!window.setup'),'peer setup unavailable');
            const config=await page.ev('('+prepare+')("'+name+'",'+overlap+')',60000);
            const startup=performance.now()-start;
            assert.equal(config.device.isFallbackAdapter,false);
            const raw=testing?await page.ev('('+validate+')('+JSON.stringify(checks(overlap))+')',120000):
              await page.ev('('+time+')('+JSON.stringify(points)+','+warm+')',120000);
            assert.deepEqual(await page.ev('window.pickTest.errors'),[]);
            if(name==='world')assert.deepEqual(await page.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
            assert.deepEqual(page.errors(),[]);
            accept({round,name,overlap,...config,startup,...raw});
          }catch(e){console.error(page.errors().slice(0,3));throw e;}
          finally{await page.close();}
        }
      }finally{await browser.close();}
    }
  }finally{server.close();server.closeAllConnections();}
}
