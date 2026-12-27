import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,join,sep} from 'node:path';
import {createServer} from 'node:http';
import {launch} from './browser.mjs';
import {sha} from './engine-queue.mjs';
import {build,keys,order,paired,count,params,peerPage,source,patch} from './dynamic-tint-build.mjs';

async function verify(n,{X,Y,eye,spacing,sz}){
  const {draw,device:d}=window.bench,canvas=document.querySelector('canvas');
  const ctx=canvas.getContext('webgpu'),w=canvas.width,h=canvas.height,config=ctx.getConfiguration();
  if(!(config.usage&GPUTextureUsage.COPY_SRC))ctx.configure({...config,usage:config.usage|GPUTextureUsage.COPY_SRC});
  const read=d.createBuffer({size:w*h*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const frames=[],checks=[],writes=[],calls={},palette=[[255,255,0],[0,255,255],[255,0,255],[0,255,0]];
  let bytes=0,previous;
  for(const [C,k] of [[GPUQueue,'writeBuffer'],[GPURenderPassEncoder,'drawIndexed'],[GPURenderBundleEncoder,'drawIndexed'],[GPURenderPassEncoder,'executeBundles']]){
    const old=C.prototype[k];
    C.prototype[k]=function(...args){
      if(k==='writeBuffer'){
        const unit=args[2].BYTES_PER_ELEMENT??1;
        bytes+=args[4]==null?args[2].byteLength-(args[3]??0)*unit:args[4]*unit;
      }else{
        const key=C.name+'.'+k+(k==='drawIndexed'?':'+args.slice(0,2).join(','):'');
        calls[key]=(calls[key]??0)+1;
      }
      return old.apply(this,args);
    };
  }
  for(let t=1;t<=n;t++){
    bytes=0;const tex=ctx.getCurrentTexture();
    draw(t);writes.push(bytes);
    const enc=d.createCommandEncoder();
    enc.copyTextureToBuffer({texture:tex},{buffer:read,bytesPerRow:w*4},[w,h]);d.queue.submit([enc.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const data=read.getMappedRange(),a=new Uint8Array(data),bins=[0,0,0,0];
    for(let i=0;i<X*Y;i++){
      const x=(i%X-(X-1)/2)*spacing,y=(Math.floor(i/X)-(Y-1)/2)*spacing;
      const u=Math.floor(w/2+h*x/(eye-sz)),v=Math.floor(h/2-h*y/(eye-sz)),k=4*(v*w+u);
      const id=(Math.floor(2*x)+2*Math.floor(2*y)+t)&3,[r,g,b]=palette[id];
      if(a[k]!==b||a[k+1]!==g||a[k+2]!==r||a[k+3]!==255)throw Error('palette '+JSON.stringify({i,t,id,u,v,bgra:[...a.slice(k,k+4)]}));
      bins[id]++;
    }
    if(bins.some(x=>x!==X*Y/4))throw Error('palette distribution');
    if([1,2,119,180,500].includes(t)){
      const mask=new Uint8Array(w*h);
      let changes=0,coverage=0;
      for(let i=0;i<mask.length;i++){
        const k=i*4;
        coverage+=mask[i]=+(!!(a[k]|a[k+1]|a[k+2]));
        if(previous&&previous[i]!==mask[i])changes++;
      }
      checks.push({t,bins,coverage,changes});previous=mask;
    }
    const hash=await crypto.subtle.digest('SHA-256',data);
    frames.push(Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join(''));
    read.unmap();
  }
  return {frames,checks,writes,calls};
}

async function timing(){
  const {draw,device:{queue}}=window.bench,samples=[],groups=[];
  let phase=0;
  for(let i=0;i<60;i++)draw(++phase);
  await queue.onSubmittedWorkDone();
  for(let j=0;j<120;j++){
    const start=performance.now();
    draw(++phase);
    const submitted=performance.now();
    await queue.onSubmittedWorkDone();
    samples.push([submitted-start,performance.now()-start]);
  }
  for(let j=0;j<20;j++){
    const start=performance.now();
    for(let k=0;k<16;k++)draw(++phase);
    const submitted=performance.now();
    await queue.onSubmittedWorkDone();
    groups.push([submitted-start,performance.now()-start]);
  }
  return {samples,groups,phase};
}

const [mode,modulesPath,...sizes]=process.argv.slice(2);
assert.ok(['smoke','verify','series','paired'].includes(mode));
assert.ok(sizes.length);
const modules=resolve(modulesPath);
const version=name=>JSON.parse(readFileSync(join(modules,name,'package.json'),'utf8')).version;
const peers={three:version('three'),babylon:version('@babylonjs/core')};
assert.deepEqual(peers,{three:'0.180.0',babylon:'8.30.0'});
const {pages,meta}=await build();
for(const h of sizes.map(Number)){
  assert.ok([1080,2160].includes(h));
  const w=h*16/9;
  pages.other=peerPage(w,h);
  const builds={meta,source:sha(source),other:sha(pages.other),patch:sha(patch),
    driver:sha(readFileSync(new URL(import.meta.url))),builder:sha(readFileSync(new URL('./dynamic-tint-build.mjs',import.meta.url)))};
  const srv=createServer((req,res)=>{
    const key=new URL(req.url,'http://localhost').pathname;
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    if(Object.hasOwn(pages,key.slice(1))){res.setHeader('content-type','text/html; charset=utf-8');res.end(pages[key.slice(1)]);return;}
    const path=resolve(modules,'.'+key);
    if(path.startsWith(modules+sep)&&path.endsWith('.js')&&(key.startsWith('/three/')||key.startsWith('/@babylonjs/core/'))){
      try{res.setHeader('content-type','application/javascript');res.end(readFileSync(path));return;}catch{}
    }
    res.writeHead(204);res.end();
  });
  const b=await launch({width:w,height:h,developer:false});
  let ref;
  try{
    await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));
    const sequence=mode==='series'?order.flat():mode==='paired'?paired:keys;
    for(const [j,k] of sequence.entries()){
      const wl=k==='world'||k==='columns',start=performance.now();
      const p=await b.page('http://127.0.0.1:'+srv.address().port+'/'+(wl?k+'?manual=1&size='+w+'x'+h:'other'));
      try{
        if(wl){
          await p.ready(30000);
          await p.ev('window.bench={device:wl.renderer.device,draw:t=>{wl.io.write({phase:t});wl.step(1);wl.frame(0)}};true');
        }else{
          assert.ok(await p.until('!!window.setup'));
          await p.ev('window.setup("'+k+'",'+JSON.stringify(params)+').then(x=>{window.bench=x;return true})',60000);
        }
        const setupMs=performance.now()-start;
        const device=await p.ev(`(()=>{
          const c=document.querySelector('canvas'), {format,alphaMode,usage}=c.getContext('webgpu').getConfiguration();
          const {vendor,architecture,isFallbackAdapter}=window.bench.device.adapterInfo;
          return {width:c.width,height:c.height,format,alphaMode,usage,vendor,architecture,isFallbackAdapter,agent:navigator.userAgent};
        })()`);
        assert.deepEqual([device.width,device.height,device.format,device.isFallbackAdapter],[w,h,'bgra8unorm',false]);
        const test=mode==='verify'||mode==='smoke';
        const raw=await p.ev(test?'('+verify+')('+(mode==='verify'?500:5)+','+JSON.stringify(params)+')':'('+timing+')()',120000);
        const stats=wl?await p.ev('wl.stats()'):null;
        if(wl){
          assert.equal(stats.triangles,count*12);assert.equal(stats.draws,1);assert.equal(stats.dynamic,count);
          assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
        }
        const record={mode,k,j,w,h,peers,builds,stats,setupMs,device,...raw};
        console.log(JSON.stringify(record));
        assert.deepEqual(p.errors(),[]);
        if(test){
          ref??=raw.frames;
          const index=raw.frames.findIndex((v,i)=>v!==ref[i]);
          assert.equal(index,-1,k+' first mismatch at phase '+(index+1));
        }
      }catch(e){console.error(k,p.errors().slice(0,3));throw e;}finally{await p.close();}
    }
  }finally{await b.close();srv.close();srv.closeAllConnections();}
}
