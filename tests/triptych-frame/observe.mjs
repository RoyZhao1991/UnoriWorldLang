// Correctness pages only. Keep actual mips, resolves and shader entry points.
// Neither the author program nor the command stream receives a substitute pass.
export function observe(){
  const pipelines=new WeakMap(),views=new WeakMap(),encoders=new WeakMap();
  const rows=[];
  let canvas,hdr,depth,sent=0;
  const ctx=GPUCanvasContext.prototype,config=ctx.configure,current=ctx.getCurrentTexture;
  const X=GPUTextureUsage;
  ctx.configure=function(d){
    return config.call(this,{...d,usage:(d.usage??X.RENDER_ATTACHMENT)|X.COPY_SRC});
  };
  ctx.getCurrentTexture=function(){
    return canvas=current.call(this);
  };
  const gpu=GPUDevice.prototype,create=gpu.createTexture,pipeline=gpu.createRenderPipelineAsync;
  gpu.createTexture=function(d){
    if(d.format==='rgba16float'&&(d.sampleCount??1)===1&&(d.usage&X.RENDER_ATTACHMENT)&&
       !(d.usage&(X.TRANSIENT_ATTACHMENT??0)))d={...d,usage:d.usage|X.COPY_SRC};
    return create.call(this,d);
  };
  gpu.createRenderPipelineAsync=async function(d){
    const p=await pipeline.call(this,d);
    pipelines.set(p,d.fragment?.entryPoint??d.vertex.entryPoint);
    return p;
  };
  const proto=GPUTexture.prototype,view=proto.createView;
  proto.createView=function(d){
    const v=view.call(this,d);
    const m=d?.baseMipLevel??0;
    views.set(v,{texture:this,shape:[this.format,Math.max(1,this.width>>m),
      Math.max(1,this.height>>m),this.sampleCount,m,d?.baseArrayLayer??0]});
    return v;
  };
  const shape=v=>v?views.get(v).shape:null;
  const cmd=GPUCommandEncoder.prototype,begin=cmd.beginRenderPass;
  cmd.beginRenderPass=function(d){
    const pass=begin.call(this,d);
    const targets=d.colorAttachments.map(a=>[shape(a.view),shape(a.resolveTarget),a.loadOp]);
    const z=d.depthStencilAttachment;
    if(z&&d.colorAttachments.length){
      const t=views.get(z.view).texture;
      if(!z.depthReadOnly)depth=t;
      else if(!t||depth!==t)throw Error('Different MSAA depth for the geometry pass');
    }
    const row={targets,depth:z?[shape(z.view),z.depthReadOnly?'read':z.depthLoadOp]:null,draws:[]};
    rows.push(row);
    encoders.set(pass,{row,texture:views.get(d.colorAttachments[0]?.view)?.texture});
    return pass;
  };
  const draw=GPURenderPassEncoder.prototype,set=draw.setPipeline;
  draw.setPipeline=function(p){
    const r=encoders.get(this);
    r.name=pipelines.get(p);
    if(!r.name)throw Error('Untracked pipeline');
    if(r.name==='lens')hdr=r.texture;
    if(r.name==='grade_fs'&&canvas!==r.texture)throw Error('Unexpected display target');
    return set.call(this,p);
  };
  for(const key of ['draw','drawIndexed']){
    const original=draw[key];
    draw[key]=function(n,instances=1,...args){
      const {row,name}=encoders.get(this);
      row.draws.push([name,key,n,instances]);
      return original.call(this,n,instances,...args);
    };
  }
  const queue=GPUQueue.prototype,submit=queue.submit;
  queue.submit=function(...args){sent++;return submit.apply(this,args);};
  globalThis.traceFrame=(device,w,h,ids)=>{
    const display=canvas,linear=hdr,passes=rows.splice(0),submits=sent;
    canvas=null;hdr=null;depth=null;sent=0;
    if(!device)return;
    for(const target of [linear,display]){
      if(target?.width!==w||target.height!==h||target.sampleCount!==1||
          !(target.usage&X.COPY_SRC))throw Error('Missing native frame target');
    }
    if(linear.format!=='rgba16float'||!['bgra8unorm','rgba8unorm'].includes(display.format))
      throw Error('Unsupported image format');
    // Copy both planes in the same task as the canvas draw. All supported
    // widths have 256-byte aligned rows, including the display plane.
    const n=w*h,e=device.createCommandEncoder();
    if(w*4%256)throw Error('Unexpected row alignment');
    const b=device.createBuffer({size:n*12,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    e.copyTextureToBuffer({texture:linear},{buffer:b,bytesPerRow:w*8},[w,h]);
    e.copyTextureToBuffer({texture:display},{buffer:b,offset:n*8,bytesPerRow:w*4},[w,h]);
    submit.call(device.queue,[e.finish()]);
    return b.mapAsync(GPUMapMode.READ).then(async()=>{
      const words=b.getMappedRange();
      const src=new Float16Array(words,0,n*4),rgba=new Uint8Array(words,n*8,n*4);
      const bands=Array.from({length:3},()=>({lit:0,peak:0}));
      for(let i=0;i<n;i++){
        const k=i*4,peak=Math.max(src[k],src[k+1],src[k+2]);
        if(!Number.isFinite(src[k]+src[k+1]+src[k+2]+src[k+3]))throw Error('Invalid linear output');
        const band=bands[Math.floor(3*i/n)];
        if(peak>0)band.lit++;
        band.peak=Math.max(peak,band.peak);
        if(display.format==='bgra8unorm'){
          const a=rgba[k];rgba[k]=rgba[k+2];rgba[k+2]=a;
        }
      }
      const sha=async bytes=>new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)).toHex();
      const points=[[140,29],[289,22]].map(([x,y])=>{
        // Nearest centre, taking the smaller index for half-pixel ties.
        x=Math.ceil((x+.5)*w/320)-1;y=Math.ceil((y+.5)*w/320)-1;
        const k=4*(y*w+x);
        return {x,y,rgb:Array.from(src.subarray(k,k+3)),codes:Array.from(rgba.subarray(k,k+3))};
      });
      // Only read samples after the complete frame has been rendered.
      const saved=new Float32Array(ids.length*3);
      for(let i=0;i<ids.length;i++)for(let c=0;c<3;c++)saved[3*i+c]=src[4*ids[i]+c];
      return {saved:new Uint8Array(saved.buffer).toBase64(),passes,submits,bands,points,hdr:await sha(src),rgba:await sha(rgba),
        hdrFormat:linear.format,canvasFormat:display.format};
    }).finally(()=>b.destroy());
  };
}

// Freeze only the simulation clock. Force one fresh render at every sample,
// including paused states, so reused surfaces cannot mask a mismatch.
export async function capture(w,ticks,ids){
  const r=wl.renderer,c=wl.world.cinema,count=c.stats.frames,h=w*9/16,m=wl.prog.meta;
  if(m.cinema.raySunPaths!==9||m.universe.adaptive||wl.step(ticks))throw Error('Invalid program');
  traceFrame();
  r.redraw();
  if(!wl.frame(0))throw Error('Frame skipped');
  const image=await traceFrame(r.device,w,h,ids);
  if(c.stats.frames!==count+1||r.errors.length||wl.trap||wl.lost||wl.renderScale!==1)
    throw Error('Invalid draw or device');
  const values=['live','speed','seconds'].map(key=>wl.state('main.'+key));
  const phase=wl.prog.f32[m.layout.uniforms.addr>>2];
  return {...image,ticks:wl.world.metrics().ticks,values,phase,state:wl.hash(),
    faces:c.stats.rayTriangles,cinemaPasses:c.stats.passes};
}
