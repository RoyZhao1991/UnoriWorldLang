import {drainCommands} from './vector.js';

// Same immediate-mode stream as the screen SVG. Coordinates are target pixels.
function paintLayer(canvas) {
  const c=canvas.getContext('2d');
  c.textBaseline='top';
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
      c.font=`500 ${v[i+2]}px system-ui,sans-serif`;c.fillText(s,v[i],v[i+1]);
    },
    finish(){}
  };
}

// Build only requested pyramids, sharing one filter pipeline per format.
// Each pass reads the previous level, never its own attachment.
function pyramid(dev,module,texture,cache) {
  const format=texture.format;
  if(!cache.has(format)){
    const blit=dev.createShaderModule({code:`
      @group(0) @binding(0) var img: texture_2d<f32>;
      @group(0) @binding(1) var filt: sampler;
      @fragment fn down(@location(0) uv: vec2f)->@location(0) vec4f {
        return textureSampleLevel(img,filt,uv,0.0);
      }`});
    const pipeline=dev.createRenderPipeline({layout:'auto',vertex:{module,entryPoint:'fullscreen'},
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
  return encoder=>{
    for(const [group,desc] of passes){
      const pass=encoder.beginRenderPass(desc);
      pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.draw(3);pass.end();
    }
  };
}

export function textureBank(dev,prog,screen,module) {
  const {meta,i32,f32}=prog,L=meta.layout,G=GPUTextureUsage;
  const pyramids=new Map(),resources=[],entries=new Map(),samplers=new Map(),stats=Object.create(null);
  let closed=false;
  for(const row of meta.textures){
    const {id,width,height,kind,name}=row;
    const mip=row.filter==='mipmap';
    const mipLevelCount=mip?Math.floor(Math.log2(Math.max(width,height)))+1:1;
    const texture=dev.createTexture({size:[width,height],mipLevelCount,format:row.space==='linear'?'rgba8unorm':'rgba8unorm-srgb',
      usage:G.COPY_DST|G.TEXTURE_BINDING|(kind==='image'&&!mip?0:G.RENDER_ATTACHMENT)});
    const filter=row.filter==='nearest'?'nearest':'linear',mode=row.address==='repeat'?'repeat':'clamp-to-edge';
    const key=filter+mode+mip;
    if(!samplers.has(key))samplers.set(key,dev.createSampler({magFilter:filter,minFilter:filter,mipmapFilter:mip?'linear':'nearest',addressModeU:mode,addressModeV:mode}));
    resources.push(texture.createView(),samplers.get(key));
    const slots=[];
    for(const [b,batch] of meta.batches.entries()){
      if(!meta.materials[batch.mat].textures?.includes(id))continue;
      for(const view of meta.reflection?[0,4]:[0])slots.push((L.count.addr>>2)+(view*meta.batches.length+b)*meta.lodLevels);
    }
    const metrics=stats[name]={uploads:0,visible:false,bytes:width*height*4};
    for(let i=1;i<mipLevelCount;i++)metrics.bytes+=Math.max(1,width>>i)*Math.max(1,height>>i)*4;
    const t={...row,texture,slots,metrics,mips:mip&&pyramid(dev,module,texture,pyramids)};
    entries.set(name,t);
  }
  const active=t=>t.slots.some(a=>{
    for(let i=0;i<meta.lodLevels;i++)if(i32[a+i])return true;
    return false;
  });
  function paint(t){
    const count=L.cmd_n.addr>>2,base=L.cmd.addr>>2;
    prog.X['paint_'+t.id]();
    const n=i32[count];
    let i=0;
    if(n===t.last?.length) {
      while(i<n && i32[base+i]===t.last[i])i++;
      if(i===n){i32[count]=0;return;}
    }
    if(!t.layer){
      t.canvas=new OffscreenCanvas(t.width,t.height);
      t.layer=paintLayer(t.canvas);
    }
    if(n!==t.last?.length)t.last=new Int32Array(n);
    t.last.set(i32.subarray(base+i,base+n),i);
    t.layer.clear();
    drainCommands(i32,f32,L,meta.strings,t.layer);
    t.pending=t.canvas;
  }
  function external(name){
    const t=entries.get(name);
    if(closed||t?.kind!=='external')throw Error('Expected an open external texture: '+name);
    return t;
  }
  function release(t){t.frame?.close();t.pending=t.frame=null;}
  return {resources,stats,
    update(name,source){
      const t=external(name);
      if(source===screen)throw Error('Rendering feedback is not supported');
      const raw=source instanceof Uint8Array || source instanceof Uint8ClampedArray;
      const video=typeof VideoFrame!=='undefined' && source instanceof VideoFrame;
      if(!raw && !video && !(source instanceof ImageBitmap||source instanceof HTMLCanvasElement||source instanceof OffscreenCanvas||source instanceof HTMLVideoElement))throw TypeError('Expected raw RGBA, canvas, bitmap or video');
      if(raw?source.byteLength!==4*t.width*t.height:(source.displayWidth??source.videoWidth??source.width)!==t.width || (source.displayHeight??source.videoHeight??source.height)!==t.height)
        throw RangeError('Wrong frame dimensions for '+name);
      if(!raw && t.space==='linear')throw TypeError('Linear external frames require RGBA8 bytes');
      const frame=video?source.clone():null;
      release(t);t.frame=frame;t.pending=frame??(raw?new Uint8Array(source):source);
    },
    clear(name){const t=external(name);release(t);t.pending=new Uint8Array(4*t.width*t.height);},
    flush(){
      let encoder,changed=false;
      for(const t of entries.values()){
        if(!(t.metrics.visible=active(t)))continue;
        if(t.kind==='image'&&!t.metrics.uploads)t.pending=WebAssembly.Module.customSections(prog.mod,'world.image'+t.id)[0];
        if(t.kind==='paint')paint(t);
        if(!t.pending)continue;
        const size=[t.width,t.height],texture=t.texture;
        try{
          if(ArrayBuffer.isView(t.pending)||t.pending instanceof ArrayBuffer)
            dev.queue.writeTexture({texture},t.pending,{bytesPerRow:4*t.width},size);
          else dev.queue.copyExternalImageToTexture({source:t.pending},{texture,premultipliedAlpha:false},size);
          if(t.mips)t.mips(encoder??=dev.createCommandEncoder());
          t.metrics.uploads++;changed=true;
        }finally{release(t);}
      }
      if(encoder)dev.queue.submit([encoder.finish()]);
      return changed;
    },
    destroy(){
      closed=true;
      for(const t of entries.values()){release(t);t.texture.destroy();t.metrics.bytes=0;}
      entries.clear();pyramids.clear();resources.length=0;
    }
  };
}
