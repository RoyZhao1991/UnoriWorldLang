import {gpuPrograms} from './programs.js';
import {drainCommands,WordSpan} from './vector.js';
import {createInk} from './ink.js';

// Same immediate-mode stream as the screen SVG. Coordinates are target pixels.
function paintLayer(canvas,scale) {
  const c=canvas.getContext('2d');
  c.textBaseline='top';c.scale(scale,scale);
  const color=(v,i)=>`rgba(${255*v[i]},${255*v[i+1]},${255*v[i+2]},${v[i+3]})`;
  return {
    clear(){c.clearRect(0,0,canvas.width,canvas.height);},
    shape(kind,v,i){
      const x=v[i],y=v[i+1];
      c.beginPath();
      if(kind==='radial'){
        const r=v[i+2]; if(r<=0)return;
        const g=c.createRadialGradient(x,y,0,x,y,r);
        g.addColorStop(0,color(v,i+3));g.addColorStop(1,color(v,i+7));
        c.fillStyle=g;c.arc(x,y,r,0,2*Math.PI);c.fill();
      }else if(kind==='rect'){
        c.fillStyle=color(v,i+4);c.roundRect(x,y,v[i+2],v[i+3],Math.max(0,v[i+8]));c.fill();
      }else{
        c.moveTo(x,y);
        if(kind==='curve'){c.bezierCurveTo(...v.subarray(i+2,i+8));i+=4;}
        else c.lineTo(v[i+2],v[i+3]);
        if(v[i+4]<=0)return;
        c.lineWidth=v[i+4];c.lineCap='round';c.strokeStyle=color(v,i+5);c.stroke();
      }
    },
    text(s,v,i){
      c.fillStyle=color(v,i+3);c.textAlign=['left','center','right'][2*v[i+7]]??'left';
      c.font=`500 ${v[i+2]}px system-ui,"PingFang SC","Microsoft YaHei",sans-serif`;c.fillText(s,v[i],v[i+1]);
    },
    finish(){}
  };
}

// A static image or a repainted vector layer always rebuilds complete
// levels. Keep all of them in one compute pass. Only dirty rectangles
// need the render path below, which can scissor and preserve old pixels.
function mipMode(t){
  if(t.filter!=='mipmap' || (t.width===1 && t.height===1))return;
  if(t.kind==='image'||(t.kind==='paint'&&!t.constant))
    return t.moments?'moments':t.space==='linear'?'linear':'srgb';
}
async function mipPipeline(dev,mode,programs,live){
  const module=programs.createShaderModule({code:`
    @group(0) @binding(0) var src: texture_2d<f32>;
    @group(0) @binding(1) var smp: sampler;
    @group(0) @binding(2) var dst: texture_storage_2d<rgba8unorm,write>;
    @compute @workgroup_size(8,8) fn downsample(@builtin(global_invocation_id) id:vec3u){
      let size=textureDimensions(dst);
      if(any(id.xy>=size)){return;}
      let uv=(vec2f(id.xy)+0.5)/vec2f(size);
      let c=textureSampleLevel(src,smp,uv,0.);
      ${mode==='moments'?`
      // Match the bilinear footprint (BL, BR, TR, TL), including odd
      // dimensions. Retain the variance lost by averaging normal XY.
      let f=fract(uv*vec2f(textureDimensions(src))-0.5);
      let w=vec4f(1.-f.x,f.x,f.x,1.-f.x)*vec4f(f.y,f.y,1.-f.y,1.-f.y);
      let x=textureGather(0,src,smp,uv);
      let y=textureGather(1,src,smp,uv);
      let r=textureGather(2,src,smp,uv);
      let dx=(x-dot(w,x))*(255./127.);
      let dy=(y-dot(w,y))*(255./127.);
      let variance=0.5*dot(w,dx*dx+dy*dy);
      let width=sqrt(sqrt(min(1.,dot(w,r*r*r*r)+variance)));
      let value=vec4f(c.rg,width,c.a);`:mode==='srgb'?`
      let rgb=select(1.055*pow(c.rgb,vec3f(1./2.4))-.055,12.92*c.rgb,c.rgb<=vec3f(.0031308));
      let value=vec4f(rgb,c.a);`:'let value=c;'}
      textureStore(dst,vec2i(id.xy),value);
    }`});
  const filter=await programs.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'downsample'}});
  live();
  const sampler=dev.createSampler({minFilter:'linear',magFilter:'linear'});
  return texture=>{
    const levels=[],layout=filter.getBindGroupLayout(0);
    for(let i=1;i<texture.mipLevelCount;i++){
      const src=texture.createView({baseMipLevel:i-1,mipLevelCount:1,format:mode==='srgb'?'rgba8unorm-srgb':'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING});
      const dst=texture.createView({baseMipLevel:i,mipLevelCount:1});
      const group=dev.createBindGroup({layout,entries:[{binding:0,resource:src},{binding:1,resource:sampler},{binding:2,resource:dst}]});
      levels.push([group,Math.ceil(Math.max(1,texture.width>>i)/8),Math.ceil(Math.max(1,texture.height>>i)/8)]);
    }
    return (_,compute)=>{
      const pass=compute();
      pass.setPipeline(filter);
      for(const [group,x,y] of levels){pass.setBindGroup(0,group);pass.dispatchWorkgroups(x,y);}
      pass.end();
    };
  };
}

// Partial uploads share one render pipeline per format.
// Each pass reads the previous level, never its own attachment.
function pyramid(dev,module,texture,cache,programs) {
  const format=texture.format;
  if(!cache.has(format)){
    const blit=programs.createShaderModule({code:`
      @group(0) @binding(0) var img: texture_2d<f32>;
      @group(0) @binding(1) var filt: sampler;
      @fragment fn down(@location(0) uv: vec2f)->@location(0) vec4f {
        return textureSampleLevel(img,filt,uv,0.0);
      }`});
    const pipeline=programs.createRenderPipeline({layout:'auto',vertex:{module,entryPoint:'fullscreen'},
      fragment:{module:blit,entryPoint:'down',targets:[{format}]}});
    cache.set(format,{pipeline,sampler:dev.createSampler({minFilter:'linear',magFilter:'linear'})});
  }
  const {pipeline,sampler}=cache.get(format),passes=[];
  const view=i=>texture.createView({baseMipLevel:i,mipLevelCount:1});
  let from=view(0);
  for(let i=1;i<texture.mipLevelCount;i++){
    const group=dev.createBindGroup({layout:pipeline.getBindGroupLayout(0),
      entries:[{binding:0,resource:from},{binding:1,resource:sampler}]});
    from=view(i);
    passes.push([group,{colorAttachments:[{view:from,loadOp:'clear',storeOp:'store'}]}]);
  }
  return (begin,_compute,box)=>{
    let w,h,l,t,r,b;
    if(box){
      w=texture.width;h=texture.height;
      l=box.x;t=box.y;r=l+box.width;b=t+box.height;
    }
    for(const [group,desc] of passes){
      // Bilinear downsampling only touches source texels in the output
      // pixel footprint. Round out at each level, including odd sizes.
      // Loading the previous attachment is worthwhile only when the
      // skipped area dominates and the output is at least a MiB.
      if(box){
        const x=Math.max(1,w>>1),y=Math.max(1,h>>1);
        if(x*y>=262144&&(r-l)*(b-t)*2<w*h){
          l=Math.floor(l*x/w);t=Math.floor(t*y/h);
          r=Math.ceil(r*x/w);b=Math.ceil(b*y/h);
          w=x;h=y;
        }else box=null;
      }
      desc.colorAttachments[0].loadOp=box?'load':'clear';
      const pass=begin(desc);
      if(box)pass.setScissorRect(l,t,r-l,b-t);
      pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.draw(3);pass.end();
    }
  };
}

export async function textureBank(dev,prog,screen,module/*scenemaps:start*/,lease,observer/*scenemaps:end*/) {
  const {meta,i32,f32,diagnostics}=prog,L=meta.layout,G=GPUTextureUsage;
  const paints=meta.textures.filter(t=>t.kind==='paint');
  const modes=[...new Set(meta.textures.map(mipMode).filter(Boolean))];
  // Never reacquire a library after an await. The original owner may
  // already have retired while a native pipeline request was in flight.
  const programs=/*scenemaps:start*/observer??/*scenemaps:end*/gpuPrograms(dev);
  function live(){
    if(programs.closed/*scenemaps:start*/||lease?.closed/*scenemaps:end*/)
      throw Error('Texture owner closed during setup');
  }
  const [ink,...filters]=await Promise.all([paints.length && createInk(dev),...modes.map(m=>mipPipeline(dev,m,programs,live))]);
  live();
  const pyramids=programs.cache?.('mipmap')??new Map(),resources=[],entries=new Map(),stats=Object.create(null);
  let closed=false;
  // Bind one transparent texel until first use. A visible external
  // sampler can remain empty indefinitely while its producer is offline.
  let blank,empty;
  // Count additional texels, excluding the always-available logical image.
  const budget=8*1024*1024;
  const delta=(t,s)=>t.width*t.height*(s*s-t.scale*t.scale);
  let extra=0,resized=false;
  function description(t,scale){
    const width=t.width*scale,height=t.height*scale;
    const mip=t.filter==='mipmap';
    const mipLevelCount=mip?Math.floor(Math.log2(Math.max(width,height)))+1:1;
    const paint=t.kind==='paint',compute=filters[modes.indexOf(mipMode(t))];
    const format=t.space==='linear'?'rgba8unorm':'rgba8unorm-srgb';
    const desc={size:[width,height],mipLevelCount,format:compute?'rgba8unorm':format,
      viewFormats:compute?(format==='rgba8unorm'?[]:[format]):paint?['rgba8unorm']:[],
      usage:G.COPY_DST|G.TEXTURE_BINDING|(compute?G.STORAGE_BINDING:0)|(t.kind==='image'?0:G.RENDER_ATTACHMENT)};
    return {id:t.id,desc,format,compute};
  }
  function allocate(t,scale,spec=description(t,scale),texture=dev.createTexture(spec.desc),reuse=false){
    const {desc:{size:[width,height],mipLevelCount},format,compute}=spec;
    resized=true;
    extra+=delta(t,scale);
    if(t.texture){
      t.texture.destroy();
      if(t.metrics.visible)t.ink?.retarget(texture,scale);
      else{t.ink?.destroy();t.ink=null;}
      t.scaledInk=t.layer=t.canvas=t.last=null;
    }
    t.texture=texture;
    t.scale=t.metrics.scale=scale;
    resources[t.id]=compute?texture.createView({format,usage:G.TEXTURE_BINDING}):texture.createView();
    t.metrics.bytes=width*height*4;
    for(let i=1;i<mipLevelCount;i++)t.metrics.bytes+=Math.max(1,width>>i)*Math.max(1,height>>i)*4;
    if(!reuse)t.mips=compute?compute(texture):mipLevelCount>1&&pyramid(dev,module,texture,pyramids,programs);
  }
  const samplers=meta.samplers.map(row=>{
    const mip=row.filter==='mipmap';
    const filter=row.filter==='nearest'?'nearest':'linear',mode=row.address==='repeat'?'repeat':'clamp-to-edge';
    return dev.createSampler({maxAnisotropy:mip?2:1,magFilter:filter,minFilter:filter,mipmapFilter:mip?'linear':'nearest',addressModeU:mode,addressModeV:mode});
  });
  for(const row of meta.textures){
    const {id,width,height,kind,name,filter}=row;
    const slots=[];
    for(const [b,batch] of meta.batches.entries()){
      if(!meta.materials[batch.mat].textures?.includes(id))continue;
      const uv=kind==='paint'&&filter!=='nearest'&&meta.meshes[batch.mesh].uvSpan;
      // Store squared world units per texel once. Only the largest
      // projected footprint needs a length conversion each frame.
      const span=uv&&uv.map((s,j)=>(s/(j<3?width:height))**2);
      for(const view of meta.reflection?[0,4]:[0])slots.push({index:(view*meta.batches.length+b)*meta.lodLevels,span:!view&&span});
    }
    const metrics=stats[name]={uploads:0,uploadedBytes:0,devicePaints:0,visible:false,bytes:0,scale:1};
    const t={...row,slots,metrics,scale:1,maxScale:Math.max(1,Math.min(4,Math.floor(4096/Math.max(width,height))))};
    entries.set(name,t);
  }
  // Screen pixels per logical pixel, estimated from visible instance scale,
  // projected centre depth and the UV Jacobian measured at compile time.
  const off=n=>L[n].addr>>2;
  const F=off('frame'),first=off('first'),count=off('count'),visible=off('visible'),bounds=off('bounds'),insts=off('insts');
  const immutable=meta.textures.every(t=>t.kind==='image');
  function active(t,focal,secondary){
    let present=secondary?.has(t.id)??false,peak=0;
    if(secondary)t.metrics.secondary=present;
    const cap=(t.maxScale/focal)**2;
    slots: for(const {index,span} of t.slots)for(let l=0;l<meta.lodLevels;l++){
      const n=i32[count+index+l];if(!n)continue;
      present=true;
      if(t.kind!=='paint'||t.maxScale<=1)break slots;
      if(!span)continue;
      const a=visible+i32[first+index+l];
      for(let j=a;j<a+n;j++){
        const id=i32[j],k=insts+16*id+8,b=bounds+4*id;
        const depth=f32[F+12]*f32[b]+f32[F+13]*f32[b+1]+f32[F+14]*f32[b+2]+f32[F+15];
        const x=f32[k],y=f32[k+1],z=f32[k+2];
        const xx=x*x,yy=y*y,zz=z*z;
        const d=Math.max(f32[F+31],depth);
        const squared=Math.max(xx*span[0]+yy*span[1]+zz*span[2],xx*span[3]+yy*span[4]+zz*span[5])/(d*d);
        peak=Math.max(peak,squared);
        if(peak>=cap)break slots;
      }
    }
    t.metrics.visible=present;
    if(!present)return 0;
    const density=Math.sqrt(peak)*focal;
    let scale=t.scale;
    while(scale<t.maxScale&&density>scale*1.1)scale++;
    while(scale>1&&density<(scale-1)*.8)scale--;
    t.wanted=scale;
    if(scale<t.scale)allocate(t,scale);
    return delta(t,scale);
  }
  function layer(target,s){
    if(s===1)return target;
    const values=new Float32Array(13);
    return {
      shape(kind,v,i,n){
        values.set(v.subarray(i,i+n));
        const coords=kind==='rect'?4:kind==='radial'?3:kind==='curve'?9:5;
        for(let j=0;j<coords;j++)values[j]*=s;
        if(kind==='rect')values[8]*=s;
        target.shape(kind,values,0,n);
      },
      text(str,v,i){
        values.set(v.subarray(i,i+8));
        values[0]*=s;values[1]*=s;values[2]*=s;
        target.text(str,values,0);
      },
      finish(){}
    };
  }
  function paint(t){
    if(t.constant&&t.last)return;
    const count=L.cmd_n.addr>>2,base=L.cmd.addr>>2;
    prog.X['paint_'+t.id]();
    const n=i32[count];
    if(t.constant)t.last=true;
    else{
      t.last??=new WordSpan();
      if(!t.last.update(i32,base,n)){i32[count]=0;return;}
    }
    if(n>0&&f32[base]===1&&f32[base+8]===1){
      t.ink??=ink.stream(t.texture,t.metrics,t.scale);
      t.ink.reset();
      drainCommands(i32,f32,L,meta.strings,t.scaledInk??=layer(t.ink,t.scale));
      const sent=t.ink.send();
      if(sent!==null){
        t.metrics.uploadedBytes+=sent;
        t.metrics.devicePaints++;
        return t.ink.draw;
      }
      i32[count]=n;
    }
    if(!t.layer){
      t.canvas=new OffscreenCanvas(t.texture.width,t.texture.height);
      t.layer=paintLayer(t.canvas,t.scale);
    }
    t.layer.clear();
    drainCommands(i32,f32,L,meta.strings,t.layer);
    t.pending=t.canvas;
  }
  function external(name){
    const t=entries.get(name);
    if(closed||t?.kind!=='external')throw Error('Expected an open external texture: '+name);
    return t;
  }
  function release(t){t.frame?.close();t.pending=t.frame=t.dirty=null;}
  const area=b=>b.width*b.height;
  function cover(a,b){
    const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);
    return {x,y,width:Math.max(a.x+a.width,b.x+b.width)-x,height:Math.max(a.y+a.height,b.y+b.height)-y};
  }
  // New streams start with a full refresh. Hide/reveal may accumulate
  // arbitrarily many updates, but keeps one snapshot and at most four
  // subregions. Budget 64 KiB of bandwidth for each extra queue call.
  const cost=16384; // RGBA texels
  function region(t,box,stream){
    const {x,y,width,height}=box;
    if(![x,y,width,height].every(Number.isInteger)||x<0||y<0||width<1||height<1||x+width>t.width||y+height>t.height)
      throw RangeError('Invalid dirty rectangle for '+t.name);
    const prev=t.dirty,next={x,y,width,height};
    if(t.stream!==stream||t.pending&&!prev)return null;
    if(!prev)return next;
    const all=cover(prev,next);
    if(stream!==Uint8Array||area(all)<=cost)return all;
    const parts=prev.parts??[prev];
    let best=Infinity,k=0,joined;
    for(let i=0;i<parts.length;i++){
      const both=cover(parts[i],next),extra=area(both)-area(parts[i]);
      if(extra<best){best=extra;k=i;joined=both}
    }
    if(parts.length<4&&best>area(next)+cost)parts.push(next);
    else parts[k]=joined;
    if(parts.length>1){
      const pixels=parts.reduce((n,p)=>n+area(p),0);
      if(pixels+(parts.length-1)*cost<area(all)){all.parts=parts;all.pixels=pixels}
    }
    return all;
  }
  const jobs=[];
  // A narrow dirty column can span almost the entire frame in memory.
  // Keep the CPU mirror in place for coalescing, pack only once on flush.
  // Share at most one MiB of scratch across all streams in this bank.
  let scratch;
  // Byte pitches. Copy contiguous bands once. In skinny columns the
  // per-line typed array views can cost more than the data itself.
  // The destination is always an owned, zero-offset scratch or mirror.
  function rows(src,dst,start,offset,pitch,step,width,height){
    if(pitch===width&&step===width){
      dst.set(src.subarray(start,start+width*height),offset);
    }else if(height>=8&&width<=256&&!(src.byteOffset&3)){
      const a=new Uint32Array(src.buffer,src.byteOffset,src.byteLength/4);
      const b=new Uint32Array(dst.buffer);
      let i=start/4,j=offset/4;
      for(let y=0;y<height;y++,i+=pitch/4,j+=step/4)
        for(let x=0;x<width/4;x++)b[j+x]=a[i+x];
    }else{
      for(let y=0;y<height;y++,start+=pitch,offset+=step)dst.set(src.subarray(start,start+width),offset);
    }
  }
  function rgba(t,box,size){
    let data=t.pending,pitch=t.width*4,offset=0;
    if(box){
      offset=pitch*box.y+4*box.x;
      const stride=box.width*4,n=stride*box.height;
      if(stride*2<=pitch && box.height>1 && n<=1048576){
        if(!scratch || scratch.length<n)scratch=new Uint8Array(2**Math.ceil(Math.log2(n)));
        rows(data,scratch,offset,0,pitch,stride,stride,box.height);
        data=scratch.subarray(0,n);pitch=stride;offset=0;
      }
    }
    dev.queue.writeTexture({texture:t.texture,origin:box?[box.x,box.y]:[0,0]},
      data,{bytesPerRow:pitch,offset},size);
  }
  function pixels(t){
    if(prog.image)return prog.image(t.id);
    const before=diagnostics?.clock();
    const data=WebAssembly.Module.customSections(prog.mod,'world.image'+t.id)[0];
    diagnostics?.texture(t.id,'decode',before,data.byteLength);
    return data;
  }
  /*scenemaps:start*/
  let retry=false,visibilityEpoch=0;
  function loadImages(){
    const needed=[];
    visibilityEpoch++;
    for(const t of entries.values())if(t.metrics.visible){
      t.lastVisible=visibilityEpoch;
      if(!t.texture)needed.push(t);
    }
    if(!needed.length){retry=false;return false;}
    const specs=needed.map(t=>description(t,1));
    retry=true;
    lease.populate(specs,matches=>{
      let encoder;
      const compute=()=>(encoder??=dev.createCommandEncoder()).beginComputePass();
      for(const [i,t] of needed.entries()){
        const {item,reuse,old}=matches[i];
        if(old){
          resources[old.id]=empty;
          old.texture=null;old.metrics.bytes=0;
          old.metrics.evictions=(old.metrics.evictions??0)+1;
        }
        allocate(t,1,specs[i],item.texture,reuse);
        if(reuse){
          t.metrics.reused=true;
          diagnostics?.reused?.(t.id,t.metrics.bytes);
          continue;
        }
        t.pending=pixels(t);
        const n=4*t.width*t.height;
        if(t.pending.byteLength!==n)throw Error('Invalid image dimensions for '+t.name);
        const before=diagnostics?.clock();
        try{rgba(t,null,[t.width,t.height]);}finally{release(t);}
        t.metrics.uploadedBytes+=n;t.metrics.uploads++;
        diagnostics?.texture(t.id,'upload',before,n);
        if(t.mips)t.mips(null,compute);
        t.mips=null;
      }
      // Submit one immutable mip batch under the same validation scope.
      // The queue preserves its order relative to the consuming draw.
      if(encoder)dev.queue.submit([encoder.finish()]);
    },available=>{
      // A complete matching plan is required before modifying any binding.
      if(!empty)return;
      const buckets=new Map(),plan=[];
      for(const t of entries.values()){
        if(t.metrics.visible||!t.texture||!available(t.texture))continue;
        const key=JSON.stringify(description(t,1).desc);
        if(!buckets.has(key))buckets.set(key,[]);
        buckets.get(key).push(t);
      }
      for(const values of buckets.values())values.sort((a,b)=>b.lastVisible-a.lastVisible);
      for(const {desc} of specs){
        const victim=buckets.get(JSON.stringify(desc))?.pop();
        if(!victim)return;
        plan.push(victim);
      }
      return plan;
    });
    retry=false;
    return true;
  }
  /*scenemaps:end*/
  return {stats,samplers,
    /*scenemaps:start*/// Only consulted while quoting another world's first draw.
    // Reuse the same descriptors as the real visibility-driven upload.
    unissuedImages(){
      const result=[];
      for(const t of entries.values())if(!t.texture)result.push(description(t,1));
      return result;
    },
    /*scenemaps:end*/
    get resources(){
      for(const t of entries.values())if(!resources[t.id]){
        blank??=/*scenemaps:start*/(lease??/*scenemaps:end*/dev/*scenemaps:start*/)/*scenemaps:end*/.createTexture({size:[1,1],format:'rgba8unorm',usage:G.TEXTURE_BINDING});
        empty??=blank.createView();
        resources[t.id]=empty;
      }
      return resources;
    },
    update(name,source,dirty){
      const t=external(name);
      if(source===screen)throw Error('Rendering feedback is not supported');
      const raw=source instanceof Uint8Array || source instanceof Uint8ClampedArray;
      const video=typeof VideoFrame!=='undefined' && source instanceof VideoFrame;
      if(!raw && !video && !(source instanceof ImageBitmap||source instanceof HTMLCanvasElement||source instanceof OffscreenCanvas||source instanceof HTMLVideoElement))throw TypeError('Expected raw RGBA, canvas, bitmap or video');
      if(raw?source.byteLength!==4*t.width*t.height:(source.displayWidth??source.videoWidth??source.width)!==t.width || (source.displayHeight??source.videoHeight??source.height)!==t.height)
        throw RangeError('Wrong frame dimensions for '+name);
      if(!raw && t.space==='linear')throw TypeError('Linear external frames require RGBA8 bytes');
      if(dirty!==undefined&&(video||source instanceof HTMLVideoElement))throw TypeError('Video frames require a full refresh');
      const stream=raw?Uint8Array:source.constructor;
      const box=dirty===undefined?null:region(t,dirty,stream);
      const frame=video?source.clone():null;
      release(t);
      t.stream=stream;t.dirty=box;
      if(raw){
        // Snapshot synchronously. writeTexture copies its input, so the
        // same storage may be filled again even with work in flight.
        if(dirty&&t.staging){
          const pitch=t.width*4,start=pitch*dirty.y+dirty.x*4;
          rows(source,t.staging,start,start,pitch,pitch,dirty.width*4,dirty.height);
        }else{
          t.staging??=new Uint8Array(source.byteLength);
          t.staging.set(source);
        }
        t.pending=t.staging;
      }else{
        t.staging=null;t.frame=frame;t.pending=frame??source;
      }
    },
    clear(name){
      const t=external(name);release(t);t.stream=t.staging=null;
    },
    get resized(){return resized;},
    flush(countsChanged=true,secondary){
      let changed=false;
      resized=false;
      // Image residency and visibility depend only on the batch counts.
      // Dynamic sources and projected vector targets still advance each frame.
      if(immutable&&!countsChanged/*scenemaps:start*/&&!retry/*scenemaps:end*/)return false;
      const focal=f32[F+27]/(2*Math.hypot(f32[F+24],f32[F+25],f32[F+26]));
      let growth=0;
      for(const t of entries.values())growth+=active(t,focal,secondary);
      /*scenemaps:start*/if(lease&&immutable)return loadImages();/*scenemaps:end*/
      // Keep hidden high-resolution copies warm until they block a visible
      // request. Do not let material/instance order decide when to evict.
      if(extra+growth>budget)for(const t of entries.values()){
        if(!t.metrics.visible&&t.scale>1)allocate(t,1);
        if(extra+growth<=budget)break;
      }
      for(const t of entries.values()){
        if(t.kind==='external' && !t.stream){
          if(t.texture){
            t.texture.destroy();
            resources[t.id]=t.texture=t.mips=null;
            t.metrics.bytes=0;
            t.metrics.uploads++;
            resized=changed=true;
          }
          continue;
        }
        if(!t.metrics.visible)continue;
        let s=t.wanted;
        while(s>t.scale&&extra+delta(t,s)>budget)s--;
        if(!t.texture || s!==t.scale)allocate(t,s);
        if(t.kind==='image'&&!t.metrics.uploads)t.pending=pixels(t);
        const draw=t.kind==='paint'&&paint(t);
        if(!draw&&!t.pending)continue;
        const texture=t.texture,box=t.dirty,size=box?[box.width,box.height]:[texture.width,texture.height];
        const before=diagnostics?.clock();
        try{
          if(draw)jobs.push(draw);
          else if(box?.parts){
            for(const p of box.parts)rgba(t,p,[p.width,p.height]);
          }else if(ArrayBuffer.isView(t.pending)||t.pending instanceof ArrayBuffer)
            rgba(t,box,size);
          else{
            const origin=box?[box.x,box.y]:undefined;
            dev.queue.copyExternalImageToTexture({source:t.pending,origin},{texture,origin,premultipliedAlpha:false},size);
          }
          if(t.mips)jobs.push(box?(begin,compute)=>t.mips(begin,compute,box):t.mips);
          if(!draw){
            const bytes=4*(box?.pixels??size[0]*size[1]);
            t.metrics.uploadedBytes+=bytes;
            diagnostics?.texture(t.id,'upload',before,bytes);
          }
          t.metrics.uploads++;changed=true;
        }finally{release(t);}
      }
      return changed;
    },
    encode(begin,compute){
      for(const submit of jobs)submit(begin,compute);
      jobs.length=0;
    },
    destroy(){
      closed=true;jobs.length=0;
      for(const t of entries.values()){release(t);t.ink?.destroy();/*scenemaps:start*/if(!lease)/*scenemaps:end*/t.texture?.destroy();t.metrics.bytes=0;}
      scratch=null;/*scenemaps:start*/if(!lease)/*scenemaps:end*/blank?.destroy();entries.clear();pyramids.clear();resources.length=0;
    }
  };
}
