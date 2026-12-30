// Install before engine initialization on image-comparison pages only.
export function observe(){
  const packed='rg11b10ufloat',X=GPUTextureUsage;
  const devices=new WeakMap(),contexts=new WeakMap(),textures=new WeakMap(),views=new WeakMap();
  function record(device){
    let r=devices.get(device);
    if(!r){r={targets:new Set()};devices.set(device,r);}
    return r;
  }
  const ctx=GPUCanvasContext.prototype,configure=ctx.configure,current=ctx.getCurrentTexture;
  ctx.configure=function(desc){
    const out=configure.call(this,{...desc,usage:(desc.usage??X.RENDER_ATTACHMENT)|X.COPY_SRC});
    const r=record(desc.device);
    r.canvas=null;
    contexts.set(this,r);
    return out;
  };
  ctx.getCurrentTexture=function(...args){
    const texture=current.apply(this,args),r=contexts.get(this);
    if(r)r.canvas=texture;
    return texture;
  };

  // Only single-sample textures can be copied. Never add a copy use to
  // a transient tile attachment, or change the sample count of a render.
  const dev=GPUDevice.prototype,create=dev.createTexture;
  dev.createTexture=function(desc){
    if(desc.format===packed&&desc.sampleCount===4)globalThis.orbitSamples=desc.sampleCount;
    if(desc.format!==packed||(desc.sampleCount??1)!==1||(desc.usage&(X.TRANSIENT_ATTACHMENT??0)))
      return create.call(this,desc);
    const tex=create.call(this,{...desc,usage:desc.usage|X.COPY_SRC}),r=record(this);
    textures.set(tex,r);
    r.targets.add(tex);
    return tex;
  };
  // A sky cache can have the same dimensions as the resolved radiance.
  // Prefer the actual first color resolve of the depth-tested scene pass.
  const tp=GPUTexture.prototype,view=tp.createView,destroy=tp.destroy;
  tp.createView=function(...args){
    const result=view.apply(this,args);
    if(textures.has(this))views.set(result,this);
    return result;
  };
  tp.destroy=function(...args){
    const r=textures.get(this);
    if(r){
      r.targets.delete(this);
      if(r.main===this)r.main=null;
      textures.delete(this);
    }
    return destroy.apply(this,args);
  };
  const cmd=GPUCommandEncoder.prototype,begin=cmd.beginRenderPass;
  cmd.beginRenderPass=function(desc){
    const pass=begin.call(this,desc);
    const tex=views.get(desc.colorAttachments?.[0]?.resolveTarget),r=textures.get(tex);
    if(r&&desc.depthStencilAttachment)r.main=tex;
    return pass;
  };

  const sha=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
    x=>x.toString(16).padStart(2,'0')).join('');
  // The codes of each unsigned channel are monotonically ordered. Decode
  // the maxima only. Exponent 31 in *any* pixel also reaches this check.
  function decode(code,bits){
    const exponent=code>>bits,unit=1<<bits;
    if(exponent===31)throw Error('Non-finite orbit HDR pixel');
    return ((exponent?1:0)+(code&(unit-1))/unit)*2**(Math.max(1,exponent)-15);
  }
  globalThis.readOrbit=async(device,width,height,hdrOverride)=>{
    globalThis.orbitPixels=null;
    const r=record(device),canvas=r.canvas;
    r.canvas=null;
    const matches=t=>t&&t.width===width&&t.height===height&&t.sampleCount===1&&t.depthOrArrayLayers===1;
    if(!matches(canvas)||!['rgba8unorm','bgra8unorm'].includes(canvas.format))
      throw Error('Missing fresh SDR canvas or unexpected extent/format');
    let source=hdrOverride;
    if(!source){
      if(matches(r.main))source=r.main;
      else{
        const full=[...r.targets].filter(t=>matches(t)&&(t.usage&X.RENDER_ATTACHMENT));
        if(full.length!==1)throw Error('Expected one full-resolution HDR target, got '+full.length);
        source=full[0];
      }
    }
    if(!matches(source)||source.format!==packed||!(source.usage&X.COPY_SRC)||!(canvas.usage&X.COPY_SRC))
      throw Error('Invalid orbit HDR or SDR copy source');
    const row=width*4,stride=Math.ceil(row/256)*256,plane=stride*height;
    const buffer=device.createBuffer({size:2*plane,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
    const hdr=new Uint32Array(width*height),bytes=new Uint8Array(hdr.buffer),rgba=new Uint8Array(row*height);
    try{
      // In particular there must be no await, even for an already resolved
      // promise, between the caller's synchronous draw and this submission.
      const encoder=device.createCommandEncoder();
      encoder.copyTextureToBuffer({texture:source},{buffer,offset:0,bytesPerRow:stride},[width,height]);
      encoder.copyTextureToBuffer({texture:canvas},{buffer,offset:plane,bytesPerRow:stride},[width,height]);
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const data=new Uint8Array(buffer.getMappedRange());
      for(let y=0;y<height;y++){
        const p=y*stride;
        bytes.set(data.subarray(p,p+row),y*row);
        rgba.set(data.subarray(plane+p,plane+p+row),y*row);
      }
      buffer.unmap();
    }finally{buffer.destroy();}
    if(canvas.format==='bgra8unorm')for(let i=0;i<rgba.length;i+=4){
      const b=rgba[i];rgba[i]=rgba[i+2];rgba[i+2]=b;
    }
    let coverage=0,rg=0,blue=0;
    for(let i=0;i<hdr.length;i++){
      const word=hdr[i];
      if(word!==0)coverage++;
      rg=Math.max(rg,word&2047,(word>>>11)&2047);
      blue=Math.max(blue,word>>>22);
    }
    const peak=Math.max(decode(rg,6),decode(blue,5));
    const [a,b]=await Promise.all([sha(bytes),sha(rgba)]);
    globalThis.orbitPixels={hdr,rgba};
    return {hdr:a,rgba:b,peak,hdrFormat:source.format,canvasFormat:canvas.format,coverage};
  };
}
