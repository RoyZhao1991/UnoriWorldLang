// Diagnostic run only. Timestamp the actual render pass on each backend.
// Wall measurements used in the release comparison do not install these hooks.
export async function probe(){
  const {draw,device:d,queue}=window.ctxBench;
  if(!d.features.has('timestamp-query'))throw Error('Missing diagnostic timestamps');
  const qs=d.createQuerySet({type:'timestamp',count:16});
  const scratch=d.createBuffer({size:128,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
  const out=d.createBuffer({size:128,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const restore=[],gpu=[],counts={};
  function wrap(C,k,fn){
    const f=C.prototype[k];C.prototype[k]=function(...a){return fn(f.bind(this),a)};
    restore.push(()=>C.prototype[k]=f);
  }
  function bump(key,n=1){counts[key]=(counts[key]??0)+n;}
  let passes=0;
  wrap(GPUCommandEncoder,'beginRenderPass',(f,[desc])=>{
    bump('passes');const offset=passes++*2;
    return f({...desc,timestampWrites:{querySet:qs,beginningOfPassWriteIndex:offset,endOfPassWriteIndex:offset+1}});
  });
  wrap(GPUQueue,'writeBuffer',(f,a)=>{
    const unit=a[2].BYTES_PER_ELEMENT??1;
    bump('bytes',a[4]==null?a[2].byteLength-(a[3]??0)*unit:a[4]*unit);
    bump('writes');return f(...a);
  });
  for(const [C,k] of [[GPUQueue,'submit'],[GPURenderPassEncoder,'drawIndexed'],[GPURenderPassEncoder,'executeBundles'],[GPURenderPassEncoder,'setBindGroup']])
    wrap(C,k,(f,a)=>{bump(k);return f(...a);});
  const renderer=window.wl?.renderer,old=renderer?.gpuSampleInterval;
  if(renderer)renderer.gpuSampleInterval=Infinity;
  const n=96;
  try{
    for(let i=0;i<n;i++){
      passes=0;draw(1.2+i*.041);
      if(passes===0||passes>8)throw Error('Unexpected pass count '+passes);
      const e=d.createCommandEncoder();
      e.resolveQuerySet(qs,0,2*passes,scratch,0);
      e.copyBufferToBuffer(scratch,0,out,0,16*passes);queue.submit([e.finish()]);counts.submit--;
      await out.mapAsync(GPUMapMode.READ);
      const v=new BigUint64Array(out.getMappedRange());
      const end=v[2*passes-1];
      if(end<=v[0])throw Error('Missing or quantized timestamps');
      gpu.push(Number(end-v[0])/1e6);out.unmap();
    }
  }finally{
    for(const undo of restore)undo();
    if(renderer)renderer.gpuSampleInterval=old;
    qs.destroy();scratch.destroy();out.destroy();
  }
  for(const k in counts)counts[k]/=n;
  return {gpu,counts};
}

// Synchronous replay of the benchmark's wall-clock sequence. Eight render
// pass pairs belong exclusively to each frame. Resolve every pair *after*
// the last queue callback. Leave engine-owned timestamps and readbacks in
// place, reporting gaps instead of choosing a nearby frame's timestamps.
export async function latencyProbe(n){
  const {draw,device,queue}=window.ctxBench;
  for(let j=0;j<60;j++)draw(j*.057);
  await queue.onSubmittedWorkDone();
  const count=n*16,size=count*8;
  const supported=device.features.has('timestamp-query');
  const qs=supported&&device.createQuerySet({type:'timestamp',count});
  const restore=[],rows=[];
  let current,resolve,out,owned;
  function wrap(type,key,fn){
    const old=type.prototype[key];
    type.prototype[key]=function(...args){
      if(current)fn(current,args,this);
      return old.apply(this,args);
    };
    restore.push(()=>type.prototype[key]=old);
  }
  try{
    wrap(GPUCommandEncoder,'beginRenderPass',(r,args,encoder)=>{
      const i=r.passes++;
      const stamp=args[0].timestampWrites;
      if(stamp){
        r.native++;
        if(stamp.beginningOfPassWriteIndex===0&&stamp.endOfPassWriteIndex===1)
          owned={encoder,set:stamp.querySet};
        return;
      }
      if(!qs||i>=8)return;
      const k=(r.frame-1)*16+i*2;
      args[0]={...args[0],timestampWrites:{querySet:qs,beginningOfPassWriteIndex:k,endOfPassWriteIndex:k+1}};
    });
    wrap(GPUCommandEncoder,'beginComputePass',r=>r.compute++);
    // An engine-owned pair is usable only if we can follow it all the
    // way to a unique 16-byte readback. Observe the application's read,
    // never inject an extra command or infer a frame from callback order.
    const mapped=new WeakMap();
    wrap(GPUCommandEncoder,'resolveQuerySet',(r,[set,index,len,buf,offset],encoder)=>{
      if(encoder===owned?.encoder&&set===owned.set&&index===0&&len===2&&offset===0)
        owned.resolved=buf;
    });
    wrap(GPUCommandEncoder,'copyBufferToBuffer',(r,[src,a,dst,b,len],encoder)=>{
      if(encoder===owned?.encoder&&src===owned.resolved&&a===0&&b===0&&len===16&&dst.size===16)
        owned.target=dst;
    });
    wrap(GPUBuffer,'mapAsync',(r,[mode],buf)=>{
      r.maps++;
      if(mode===GPUMapMode.READ&&buf===owned?.target)mapped.set(buf,r);
    });
    const read=GPUBuffer.prototype.getMappedRange;
    GPUBuffer.prototype.getMappedRange=function(...args){
      const bytes=read.apply(this,args),row=mapped.get(this);
      if(row&&bytes.byteLength===16){
        row.engineNs=Array.from(new BigUint64Array(bytes),String);
        mapped.delete(this);
      }
      return bytes;
    };
    restore.push(()=>GPUBuffer.prototype.getMappedRange=read);
    wrap(GPUQueue,'submit',r=>r.submits++);
    for(let frame=1;frame<=n;frame++){
      const r={frame,passes:0,native:0,compute:0,maps:0,submits:0,ns:null};
      current=r;owned=null;
      const start=performance.now();
      draw(frame*.047);
      const submitted=performance.now();
      current=null;
      await queue.onSubmittedWorkDone();
      r.completeMs=performance.now()-start;
      r.submitMs=submitted-start;
      rows.push(r);
    }
  }finally{
    for(const undo of restore)undo();
    if(rows.length!==n&&qs)qs.destroy();
  }
  if(qs)try{
    resolve=device.createBuffer({size,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
    out=device.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    const e=device.createCommandEncoder();
    e.resolveQuerySet(qs,0,count,resolve,0);
    e.copyBufferToBuffer(resolve,0,out,0,size);
    queue.submit([e.finish()]);
    await out.mapAsync(GPUMapMode.READ);
    const raw=new BigUint64Array(out.getMappedRange());
    for(const r of rows){
      const k=(r.frame-1)*16;
      // Preserve unsigned hardware timestamps as decimal strings. They
      // need not fit the exact integer range of a JavaScript number.
      r.ns=Array.from(raw.subarray(k,k+2*Math.min(8,r.passes)),String);
    }
    out.unmap();
  }finally{
    qs.destroy();resolve?.destroy();out?.destroy();
  }
  return {supported,rows};
}

// Keep the renderer and input clock unchanged. Rotate sampling policies in
// one live page to distinguish query readback pressure from geometry work.
export async function intervals(){
  const {device,queue,draw}=window.ctxBench;
  const r=wl.renderer,save=r.gpuSampleInterval;
  const options=[1,8,64,10000000];
  const groups=options.map(interval=>({interval,submit:[],fence:[],batch:[]}));
  const empty=[];
  try{
    for(let i=0;i<64;i++){
      const t=performance.now();queue.submit([device.createCommandEncoder().finish()]);
      await queue.onSubmittedWorkDone();empty.push(performance.now()-t);
    }
    for(let j=0;j<4;j++)for(const k of [0,1,3,2]){
      const row=groups[(k+j)%4];r.gpuSampleInterval=row.interval;
      for(let i=0;i<16;i++)draw(18+i*.037);
      await queue.onSubmittedWorkDone();
      for(let i=0;i<64;i++){
        const t=performance.now();draw(2+i*.06);row.submit.push(performance.now()-t);
        await queue.onSubmittedWorkDone();row.fence.push(performance.now()-t);
      }
      for(let b=0;b<16;b++){
        const t=performance.now();
        for(let i=0;i<16;i++)draw(2+(b*16+i)*.06);
        await queue.onSubmittedWorkDone();row.batch.push((performance.now()-t)/16);
      }
    }
  }finally{r.gpuSampleInterval=save;}
  const summary=a=>{a.sort((x,y)=>x-y);return [a[a.length>>1],a[Math.ceil(a.length*.95)-1]].map(x=>+x.toFixed(5));};
  return {empty:summary(empty),groups:groups.map(g=>[g.interval,...summary(g.submit),...summary(g.fence),...summary(g.batch)])};
}

// Compare the browser's presentation modes in one tab. Only used with an
// opaque benchmark that clears to alpha one and writes alpha one everywhere.
export async function presentation(){
  const {queue,draw}=window.ctxBench;
  const context=document.querySelector('canvas').getContext('webgpu');
  const old=context.getConfiguration();
  const groups=['opaque','premultiplied'].map(mode=>({mode,latency:[],batch:[]}));
  try{
    for(const k of [0,1,1,0,1,0,0,1]){
      const row=groups[k];
      context.configure({...old,alphaMode:row.mode});
      for(let i=0;i<12;i++)draw(3+i*.038);
      await queue.onSubmittedWorkDone();
      const l=[],b=[];
      for(let i=0;i<48;i++){
        const start=performance.now();draw(1+i*.05);await queue.onSubmittedWorkDone();
        l.push(performance.now()-start);
      }
      for(let i=0;i<8;i++){
        const start=performance.now();
        for(let j=0;j<16;j++)draw((i*16+j)*.05);
        await queue.onSubmittedWorkDone();
        b.push((performance.now()-start)/16);
      }
      row.latency.push(l.sort((a,b)=>a-b)[24]);
      row.batch.push(b.sort((a,b)=>a-b)[4]);
    }
  }finally{context.configure(old);}
  return {defaultMode:old.alphaMode,groups};
}
