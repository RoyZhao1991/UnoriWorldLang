// The ordinary WL page owns the full frame. The peers only share numerical
// code and the same parallel builder, never the WL renderer or command queue.
export function world(){
  const g=wl.world.compute;
  return {device:wl.renderer.device,version:'WorldLang',pool:g.stats.mapPool,
    async frame(phase){
      wl.io.write({phase});
      await g.prepareFrame();
      if(!wl.frame(0)||wl.trap||wl.lost||wl.renderScale!==1)throw Error('WorldLang frame');
      return wl.state('receiver.phase');
    },
    errors:wl.renderer.errors,read:k=>g.read(k)};
}

export async function peer(make,build,spec){
  const {slot,domain,config}=spec,t=new Float32Array(1),values=spec.values.map(Number);
  const engine=await make(spec);
  return {device:engine.device,version:engine.version,pool:build.stats,read:engine.read,
    get hdr(){return engine.hdr;},
    async frame(phase){
      t[0]=phase;values[slot]=t[0];
      const table=await build.parallel(0,values,domain,config);
      engine.draw(table,t);
      return t[0];
    }};
}

export async function start(phases,check){
  const a=globalThis.app=globalThis.wl?world():await init();
  if(!crossOriginIsolated)throw Error('Isolated page required');
  const {device}=a,{vendor,architecture,isFallbackAdapter}=device.adapterInfo;
  const errors=globalThis.errs??=a.errors??[];
  device.addEventListener('uncapturederror',e=>errors.push(e.error.message));
  device.lost.then(()=>errors.push('lost'));
  // Start the numerical worker pool and prime both alternating WL bindings.
  for(const v of phases){
    if(await a.frame(v)!==v)throw Error('Incorrect warmup input');
    await device.queue.onSubmittedWorkDone();
  }
  if(errors.length)throw Error(errors[0]);
  const canvas=document.querySelector('canvas');
  return {version:a.version,device:{vendor,architecture,isFallbackAdapter,agent:navigator.userAgent,
    width:canvas.width,height:canvas.height,format:canvas.getContext('webgpu').getConfiguration().format},
    pool:{...a.pool},...(check?{bytes:orbitBytes()}:{})};
}

// Read back the untonemapped f32 optical field, the actual 4x resolved
// packed HDR texture and the submitted canvas from this same frame.
export async function capture(phase,w,h){
  const d=app.device,trace={dispatches:[],draws:[],writes:[]},undo=[];
  const hash=async v=>new Uint8Array(await crypto.subtle.digest('SHA-256',v)).toHex();
  function listen(proto,k,fn){
    const original=proto[k];
    proto[k]=function(...a){fn(...a);return original.apply(this,a);};
    undo.push(()=>{proto[k]=original;});
  }
  listen(GPUComputePassEncoder.prototype,'dispatchWorkgroups',(x,y=1,z=1)=>trace.dispatches.push([x,y,z]));
  for(const key of ['draw','drawIndexed'])listen(GPURenderPassEncoder.prototype,key,
    (n,instances=1)=>trace.draws.push([n,instances]));
  listen(GPUQueue.prototype,'writeBuffer',(_,offset,a,start=0,n)=>{
    const unit=a.BYTES_PER_ELEMENT??1;
    const bytes=n===undefined?a.byteLength-start*unit:n*unit;
    const raw=new Uint8Array(a.buffer??a,(a.byteOffset??0)+start*unit,bytes);
    trace.writes.push(hash(raw).then(sha=>({bytes,offset,sha})));
  });
  let state,image;
  try{
    state=await app.frame(phase);
    image=await readOrbit(d,w,h,app.hdr);
  }finally{for(const f of undo)f();}
  trace.writes=await Promise.all(trace.writes);
  const n=w*h/4,field=new Float32Array(4*n*4);
  for(const [i,k] of ['lightA','lightB','lightC','lightD'].entries()){
    const output=await app.read(k);
    if(output.length!==n*4)throw Error('Incomplete light plane');
    field.set(output,i*n*4);
  }
  const input=(await app.read('timeValue'))[0],counts=new Uint8Array(w*h);
  const histogram={},issues=[],samples=[];
  let peak=0;
  for(let i=0;i<w*h;i++){
    const j=4*i,count=field[j+3],value=Math.max(field[j],field[j+1],field[j+2]);
    if(!Number.isFinite(value)||!(value>0))throw Error('Invalid light at '+i);
    peak=Math.max(peak,value);
    counts[i]=count;
    histogram[count]=(histogram[count]??0)+1;
    if(count!==1&&count!==3&&issues.length<10)issues.push(i);
    if(i%Math.floor(w*h/11)===0&&samples.length<11)samples.push([i,...field.slice(j,j+4)]);
  }
  if(errs.length)throw Error(errs[0]);
  return {trace,output:{state,input,image,msaa:orbitSamples,hdr32:await hash(field),
    mask:await hash(counts),histogram,issues,peak,samples}};
}
