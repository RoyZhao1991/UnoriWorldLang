// Diagnostics outside timing pages. Never persist a framebuffer. Keep only
// hashes, resource metadata and at most three localized samples per mismatch.
export function install(){
  const gpu=GPUDevice.prototype,tc=GPUTexture.prototype,cp=GPUCommandEncoder.prototype,pp=GPURenderPassEncoder.prototype;
  const X=GPUTextureUsage,Y=GPUBufferUsage;
  const references=new WeakMap(),groups=new WeakMap(),canvases=new WeakSet();
  let active,uniform,lastDraw=[],submits=0;
  const q=GPUQueue.prototype,submit=q.submit,write=q.writeBuffer;
  const records=[];
  q.submit=function(...args){submits++;return submit.apply(this,args);};
  q.writeBuffer=function(buffer,offset,data,from=0,length){
    if(buffer.size===448)records.push([buffer,offset,length===undefined?data.byteLength-from*(data.BYTES_PER_ELEMENT??1):length*(data.BYTES_PER_ELEMENT??1)]);
    return write.apply(this,arguments);
  };
  const create=gpu.createTexture,view=tc.createView,bind=gpu.createBindGroup;
  const channels={r16float:1,rg16float:2,rgba16float:4};
  gpu.createTexture=function(d){
    if(channels[d.format]&&(d.sampleCount??1)===1&&(d.usage&X.RENDER_ATTACHMENT)&&!(d.usage&(X.TRANSIENT_ATTACHMENT??0)))
      return create.call(this,{...d,usage:d.usage|X.COPY_SRC});
    return create.call(this,d);
  };
  tc.createView=function(...args){
    const v=view.apply(this,args);
    references.set(v,this);
    return v;
  };
  gpu.createBindGroup=function(d){
    const b=bind.call(this,d);
    groups.set(b,Object.fromEntries(d.entries.map(x=>[x.binding,x.resource])));
    return b;
  };
  const begin=cp.beginRenderPass,set=pp.setBindGroup;
  cp.beginRenderPass=function(d){
    const pass=begin.call(this,d),a=d.colorAttachments[0],out=references.get(a?.resolveTarget??a?.view);
    if(out){
      if(out.format==='bgra8unorm'||out.format==='rgba8unorm')canvases.add(pass);
      if(channels[out.format]&&out.sampleCount===1)lastDraw.push(out);
    }
    return pass;
  };
  pp.setBindGroup=function(i,b,...args){
    if(canvases.has(this)&&i===0){
      const g=groups.get(b);
      const f=g?.[0]?.buffer;
      if(f?.size===448){
        uniform=f;
        active={hdr:references.get(g[2]),aux:references.get(g[3]),limit:references.get(g[4]),z:references.get(g[5])};
      }
    }
    return set.apply(this,arguments);
  };
  const hex=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
  globalThis.clearFrameProbe=()=>{lastDraw=[];submits=0;records.length=0;return true;};
  globalThis.collectFrameProbe=async()=>{
    if(!active||!uniform)throw Error('final frame bind group missing');
    const frameWrites=records.filter(row=>row[0]===uniform).map(row=>row.slice(1));
    const queueSubmits=submits;
    const {z,aux,limit,hdr}=active;
    if(!z||!aux||!hdr||!(uniform.usage&Y.COPY_SRC))throw Error('final grade resources missing');
    const half=lastDraw.find(t=>t!==aux&&t.width===aux.width&&t.height===aux.height&&t.format===aux.format);
    const handles={z,half,aux};
    const e=app.device.createCommandEncoder();
    const make=size=>app.device.createBuffer({size,usage:Y.COPY_DST|Y.MAP_READ});
    const packets=[];
    for(const [name,t]of Object.entries(handles)){
      if(!t)continue;
      const {width:w,height:h,format}=t;
      const n=channels[format];
      if(!n||!(t.usage&X.COPY_SRC))throw Error('unsupported '+name+' '+format);
      const row=n*w*2,stride=(row+255)&~255;
      const b=make(h*stride);
      e.copyTextureToBuffer({texture:t},{buffer:b,bytesPerRow:stride},[w,h]);
      packets.push({name,w,h,format,n,row,stride,b});
    }
    const b=make(uniform.size);
    e.copyBufferToBuffer(uniform,0,b,0,uniform.size);
    packets.push({name:'uniform',w:uniform.size/4,h:1,n:1,format:'words',row:uniform.size,stride:uniform.size,b});
    app.device.queue.submit([e.finish()]);
    const snapshot={};
    const result={frameWrites,queueSubmits,formats:{z:z.format,aux:aux.format,hdr:hdr.format,limit:limit?.format??''},stages:{}};
    await Promise.all(packets.map(async({name,w,h,format,n,row,stride,b})=>{
      await b.mapAsync(GPUMapMode.READ);
      const bytes=new Uint8Array(row*h),source=new Uint8Array(b.getMappedRange());
      for(let y=0;y<h;y++)bytes.set(source.subarray(y*stride,y*stride+row),y*row);
      b.unmap();b.destroy();
      const digest=await hex(bytes);
      snapshot[name]={w,h,n,format,digest,data:format==='words'?new Uint32Array(bytes.buffer):new Uint16Array(bytes.buffer)};
      result.stages[name]={w,h,n,format,digest};
    }));
    globalThis.frameProbe=snapshot;
    clearFrameProbe();
    return result;
  };
}
// Compute differences where the raw hashes disagree. No screenshots or video.
export function localization(old,current,w){
  const half=x=>{
    const e=(x>>>10)&31,m=x&1023;
    return (x&32768?-1:1)*(e?1+m/1024:m/1024)*2**(Math.max(1,e)-15);
  };
  const output={};
  const inspect=(name,a,b,width,n,format)=>{
    const pixels=a.length/n;
    if(a.length!==b.length||pixels!==Math.trunc(pixels))throw Error('invalid buffers');
    let count=0,first=[],peaks=Array(n).fill(0),per=Array(n).fill(0),box=[width,pixels/width,-1,-1];
    for(let i=0;i<pixels;i++){
      let mismatch=false;
      for(let j=0;j<n;j++){
        const x=a[i*n+j],y=b[i*n+j];if(x===y)continue;
        mismatch=true;per[j]++;
        const delta=format==='half'?Math.abs(half(x)-half(y)):Math.abs(x-y);
        peaks[j]=Math.max(peaks[j],delta);
      }
      if(mismatch){
        count++;
        const x=i%width,y=Math.floor(i/width);
        box=[Math.min(box[0],x),Math.min(box[1],y),Math.max(box[2],x),Math.max(box[3],y)];
        if(first.length<3)first.push([x,y,Array.from(a.subarray(i*n,i*n+n)),Array.from(b.subarray(i*n,i*n+n))]);
      }
    }
    output[name]={count,peaks,per,box:count?box:[],first};
  };
  inspect('rgba',old.pixels.rgba,current.pixels.rgba,w,4,'unorm');
  for(const [k,a] of Object.entries(old.stages??{})){
    const b=current.stages[k];
    if(!b)throw Error('stage missing '+k);
    if(a.digest!==b.digest)inspect(k,a.data,b.data,a.w,a.n,a.format==='words'?'words':'half');
  }
  return output;
}
