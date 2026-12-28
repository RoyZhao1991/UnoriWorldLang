// Fixed-size diagnostic, never used to select passing frames. The ordinary
// regression still compares exact, uninstrumented frames. --audit reads the
// raw trace and returns 1 on any drift. --locate is an independent debugging
// pass. Its restricted viewport must never be used for frame comparisons.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {launch} from './browser.mjs';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const file=join(ROOT,'examples/courtyard/main.wl');
import {target} from './patch-target.mjs';
const {explicitCoverage,compileOpts,still,args}=target(process.argv.slice(2));
const built=compile(file,compileOpts),original=webPage(built,undefined,{explicitCoverage});
const frames=512;
const locate=args[0]==='--locate';
const spots=[[28,145],[32,157]];
function tagDraws(){
  const gpu=GPUDevice.prototype,names=new WeakMap();
  const create=gpu.createRenderPipeline,createAsync=gpu.createRenderPipelineAsync;
  gpu.createRenderPipeline=function(d){
    const p=create.call(this,d);names.set(p,d.fragment?.entryPoint);return p;
  };
  gpu.createRenderPipelineAsync=async function(d){
    const p=await createAsync.call(this,d);names.set(p,d.fragment?.entryPoint);return p;
  };
  const proto=GPUCommandEncoder.prototype,begin=proto.beginRenderPass;
  let armed;
  proto.beginRenderPass=function(d){
    if(!armed||d.colorAttachments.length!==2)return begin.call(this,d);
    const {query,x,y,draws}=armed;
    armed=null;
    const pass=begin.call(this,{...d,occlusionQuerySet:query});
    const bind=pass.setPipeline,draw=pass.drawIndexed;
    let fs;
    pass.setPipeline=function(p){fs=names.get(p);bind.call(this,p);};
    pass.drawIndexed=function(...args){
      if(draws.length>=query.count)throw Error('occlusion query capacity exceeded');
      this.beginOcclusionQuery(draws.length);
      draws.push({fs,args});
      draw.apply(this,args);
      this.endOcclusionQuery();
    };
    pass.setScissorRect(x,y,1,1);
    return pass;
  };
  window.locatePixel=async (x,y)=>{
    const dev=wl.renderer.device,draws=[];
    const query=dev.createQuerySet({type:'occlusion',count:512});
    const resolve=dev.createBuffer({size:4096,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
    const read=dev.createBuffer({size:4096,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    try{
      armed={query,x,y,draws};
      await wl.pixels(0);
      if(armed||!draws.length)throw Error('did not observe the courtyard main pass');
      const e=dev.createCommandEncoder();
      e.resolveQuerySet(query,0,draws.length,resolve,0);
      e.copyBufferToBuffer(resolve,0,read,0,draws.length*8);
      dev.queue.submit([e.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const hits=new BigUint64Array(read.getMappedRange());
      // Multiple draws can pass the depth test at different times. Report
      // every candidate, without guessing which draw was the last writer.
      return draws.filter((_,i)=>hits[i]!==0n);
    }finally{armed=null;read.destroy();resolve.destroy();query.destroy();}
  };
}
function observe(){
  const create=GPUDevice.prototype.createTexture;
  window.layers=[];
  GPUDevice.prototype.createTexture=function(d){
    if((d.sampleCount??1)!==1||![1280,640].includes(d.size[0])||
       !['rg11b10ufloat','rg16float','rgba16float'].includes(d.format))return create.call(this,d);
    const t=create.call(this,{...d,usage:d.usage|GPUTextureUsage.COPY_SRC});
    layers.push(t);
    return t;
  };
}
const page=original.replace('<head>','<head><script>('+(locate?tagDraws:observe)+')()</script>');
assert.ok(page!==original);
async function capture(){
  const px=await wl.pixels(0),dev=wl.renderer.device,enc=dev.createCommandEncoder();
  // A 64 x 64 window around the unstable spot and its half-size counterpart.
  const reads=layers.map(t=>{
    const k=t.format==='rgba16float'?8:4,w=t.width/20,y=2*w,row=256*Math.ceil(w*k/256);
    const b=dev.createBuffer({size:row*w,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    enc.copyTextureToBuffer({texture:t,origin:[0,y]},{buffer:b,bytesPerRow:row},[w,w]);
    return {b,w,y,row,k};
  });
  dev.queue.submit([enc.finish()]);
  const baseline=window.baseline??=[];
  const compare=(a,index,w,y,row,k)=>{
    const prev=baseline[index]??=a.slice();
    let changes=0;const first=[];
    for(let i=0;i<a.length;i++)if(i%row<w*k&&a[i]!==prev[i]){
      changes++;
      if(first.length<16)first.push([Math.floor((i%row)/k),y+Math.floor(i/row),i%k,prev[i],a[i]]);
    }
    return {changes,first};
  };
  const result=await Promise.all(reads.map(async({b,w,y,row,k},i)=>{
    try{
      await b.mapAsync(GPUMapMode.READ);
      const a=new Uint8Array(b.getMappedRange());
      return compare(a,i,w,y,row,k);
    }finally{b.destroy();}
  }));
  if(px.length!==1280*720*4||wl.trap||wl.lost)throw Error('invalid readback');
  result.push(compare(px,layers.length,1280,0,5120,4));
  return {result,state:wl.hash()};
}

async function run(){
  const dir=mkdtempSync(join(tmpdir(),'wl-stability-'));
  let b;
  try{
    const path=join(dir,'courtyard.html');writeFileSync(path,page);
    b=await launch({developer:false});
    const p=await b.page(pathToFileURL(path).href+'?manual=1&size=1280x720');
    await p.ready(45000);
    await p.ev('wl.step(60)');
    for(const key of ['Space','KeyG','KeyM','KeyM','KeyG']){
      await p.key(key,true);await p.key(key,false);
      await p.ev('wl.step(1);wl.frame(0)');await p.settle();
    }
    await p.ev('wl.renderer.device.queue.onSubmittedWorkDone()');
    await b.wait(500);await p.settle();
    if(locate){
      const points=[];
      for(const [x,y] of spots){
        const draws=await p.ev('locatePixel('+x+','+y+')');
        assert.ok(draws.length,'no visible indexed draw at '+x+','+y);
        for(const draw of draws){
          draw.material=built.meta.materials.find(m=>m.entry.fs===draw.fs)?.name;
          assert.ok(draw.material,'unknown fragment entry '+draw.fs);
        }
        points.push({x,y,draws});
      }
      assert.deepEqual(await p.ev('wl.renderer.errors'),[]);assert.deepEqual(p.errors(),[]);
      return {original:sha(original),diagnostic:sha(page),points};
    }
    const info=await p.ev('({adapter:wl.renderer.info,browser:navigator.userAgent,state:wl.hash(),layers:layers.map(t=>[t.width,t.height,t.format])})');
    assert.ok(info.layers.length);
    const patterns=[],trace=[];
    for(let i=0;i<frames;i++){
      const {result,state}=await p.ev('('+capture+')()');
      assert.equal(state,info.state);
      const key=JSON.stringify(result);
      if(!patterns.includes(key))patterns.push(key);
      trace.push(patterns.indexOf(key));
    }
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);assert.deepEqual(p.errors(),[]);
    return {original:sha(original),instrumented:sha(page),...info,frames,
      scope:'512 paused readbacks. Changed bytes vs frame 0. Layer windows x=0, y=width/10, side=width/20. Last row full RGBA. First 16 changes per row [x,y,byte,before,after].',
      patterns:patterns.map(x=>JSON.parse(x)),trace};
  }finally{await b?.close();rmSync(dir,{recursive:true,force:true});}
}
if(locate){
  console.log(JSON.stringify(await run()));
  process.exit(0);
}
const audit=args[0]==='--audit';
const data=audit?JSON.parse(readFileSync(still)):await run();
assert.equal(data.original,sha(original));assert.equal(data.instrumented,sha(page));
assert.equal(data.frames,frames);assert.equal(data.trace.length,frames);assert.equal(data.trace[0],0);
const changed=Array(data.layers.length+1).fill(0);
for(const index of data.trace){
  const pattern=data.patterns[index];
  assert.equal(pattern.length,changed.length);
  pattern.forEach(({changes,first},i)=>{
    assert.ok(Number.isInteger(changes)&&changes>=0&&first.length===Math.min(changes,16));
    if(changes)changed[i]++;
    for(const [x,y,byte,v,w] of first)assert.ok(x>=0&&y>=0&&byte>=0&&v!==w);
  });
}
console.error(JSON.stringify({frames,changed}));
if(!audit)console.log(JSON.stringify(data));
if(changed.some(Boolean))process.exitCode=1;
