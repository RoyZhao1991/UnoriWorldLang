// Compare identical clock ticks in two self-contained builds. GPU timings exclude
// earlier texture uploads, so also count RGBA-equivalent copies and queue wait.
import {launch} from './browser.mjs';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [oldPath, newPath, ticks='180', resolution='1280x720', names='static,move,near'] = process.argv.slice(2);
const [width,height]=resolution.split('x').map(Number);
assert.ok(oldPath&&newPath&&+ticks>0&&+ticks<=1800);
const builds={base:oldPath,current:newPath};
const data={date:new Date().toISOString(),resolution,gpuScope:'Renderer timestamps. Earlier builds may omit mip passes. Use profile-passes.mjs across versions.',warm:30,ticks:+ticks,builds:{},columns:['draw','cpu_ms','queue_ms','gpu_ms','copy_bytes','copies','passes','buffer_bytes'],runs:[]};
for(const [n,file] of Object.entries(builds))data.builds[n]=createHash('sha256').update(readFileSync(file)).digest('hex');

async function benchmark(route,total,warm){
  const r=wl.renderer,dev=r.device,q=dev.queue;
  if(r.info.fallback||!dev.features.has('timestamp-query'))throw Error('hardware timestamps required');
  const rows=[],undo=[];
  let bytes,copies,passes,buffers;
  function count(prototype,key,f){
    const orig=prototype[key];
    prototype[key]=function(...args){f(args);return orig.apply(this,args)};
    undo.push(()=>prototype[key]=orig);
  }
  function copy(size){
    copies++;
    bytes+=4*(size.width??size[0])*(size.height??size[1]);
  }
  count(GPUQueue.prototype,'copyExternalImageToTexture',a=>copy(a[2]));
  count(GPUQueue.prototype,'writeTexture',a=>copy(a[3]));
  count(GPUQueue.prototype,'writeBuffer',a=>{
    const src=a[2],element=src.BYTES_PER_ELEMENT??1;
    buffers+=a[4]===undefined?src.byteLength-(a[3]??0)*element:a[4]*element;
  });
  for(const begin of ['beginRenderPass','beginComputePass'])count(GPUCommandEncoder.prototype,begin,()=>passes++);
  const press=(kind,dy=0,dx=0)=>wl.push('pointer',kind,0,0,dx,dy,0);
  if(route==='near')press(3,-10);
  if(route==='move')press(1);
  const external=route==='scatter'||route==='dense'||route==='feed'||route==='stream'||route==='canvas';
  if(route==='frozen'||external)wl.push('key',wl.prog.meta.keys.Space,1);
  const source=external&&wl.prog.meta.textures.find(t=>t.kind==='external');
  const ctx=route==='canvas'&&new OffscreenCanvas(source.width,source.height).getContext('2d');
  const rgba=external&&!ctx&&new Uint8ClampedArray(source.width*source.height*4);
  let dirty;
  // Four edits to the same stream before one visible frame. Keep their
  // shape and byte count identical when changing only the separation.
  const patches=[];
  if(route==='scatter'||route==='dense'){
    const {width:w,height:h}=source;
    const width=Math.ceil(w/18),height=Math.ceil(h/16);
    for(let j=0;j<4;j++)patches.push({width,height,
      x:route==='dense'?j*width:(j&1)*(w-width),y:route==='dense'?height:(j>>1)*(h-height)});
  }
  function paint(i){
    const {width:w,height:h}=source;
    const y=Math.floor(h/3),height=Math.ceil(h/8),width=route==='stream'?w:Math.ceil(w/5);
    if(patches.length){
      for(const [j,p] of patches.entries())
        for(let k=p.y;k<p.y+p.height;k++)rgba.fill((i*13+j*7)&255,(k*w+p.x)*4,(k*w+p.x+p.width)*4);
    }else if(route==='stream'){
      rgba.fill((i*13)&255);
      dirty=undefined;
    }else{
      const x=Math.floor((w-width)/2);
      if(ctx){
        const gray=(i*13)&255;
        ctx.fillStyle='rgb('+gray+','+gray+','+gray+')';
        ctx.fillRect(x,y,width,height);
      }else for(let j=y;j<y+height;j++)rgba.fill((i*13)&255,(w*j+x)*4,(w*j+x+width)*4);
      dirty={x,y,width,height};
    }
  }
  const now=()=>performance.now();
  try{
    for(let i=-warm;i<total;i++){
      if(route==='move')press(0,0,(Math.sin((i+warm)/37)-Math.sin((i+warm-1)/37))*.38);
      if(external)paint(i+warm);
      bytes=copies=passes=buffers=0;
      r.gpuTimes.length=0;
      const start=now();
      if(patches.length)for(const p of patches)wl.textures.update(source.name,rgba,p);
      else if(external)wl.textures.update(source.name,ctx?ctx.canvas:rgba,dirty);
      wl.step(1);
      const draw=!!wl.frame(.5);
      const cpu=now()-start;
      let wall=cpu,gpu=null;
      if(draw){
        await q.onSubmittedWorkDone();
        wall=now()-start;
        while(!r.gpuTimes.length){
          if(now()-start>5000)throw Error('missing timestamps');
          await new Promise(res=>setTimeout(res,0));
        }
        gpu=+r.gpuTimes.at(-1).toFixed(5);
      }
      if(i>=0)rows.push([+draw,+cpu.toFixed(4),+wall.toFixed(4),gpu,bytes,copies,passes,buffers]);
    }
    return {rows,stats:wl.textures.stats,adapter:r.info,errors:r.errors,trap:wl.trap};
  }finally{for(const f of undo)f();}
}
const b=await launch({width,height,flags:['--disable-dawn-features=timestamp_quantization']});
try{
  for(const route of names.split(',')) {
    assert.ok(['near','static','move','frozen','feed','stream','canvas','scatter','dense'].includes(route));
    for(const n of ['base','current','current','base']){
      const p=await b.page(pathToFileURL(builds[n]).href+'?manual=1&size='+resolution);
      await p.ready(45000);await p.settle();
      const result=await p.ev(`(${benchmark})('${route}',${+ticks},${data.warm})`,180000);
      assert.deepEqual(p.errors(),[]);assert.deepEqual(result.errors,[]);assert.equal(result.trap,null);
      data.runs.push({route,version:n,...result});
      console.error(route,n,result.rows.filter(t=>t[0]).length,result.rows.reduce((s,t)=>s+t[4],0));
      await p.ev('wl.renderer.destroy()');
      await p.close();
    }
  }
  console.log(JSON.stringify(data));
}finally{await b.close();}
