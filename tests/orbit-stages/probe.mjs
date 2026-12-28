// Inject only on diagnostic pages, before the renderer allocates anything.
export function install(){
  const key='timestamp-query';
  const wrap=(proto,name,fn)=>{
    const orig=proto[name];
    proto[name]=function(...args){return fn(this,orig.bind(this),...args);};
  };
  wrap(GPUAdapter.prototype,'requestDevice',(adapter,next,descriptor={})=>{
    if(!adapter.features.has(key))throw Error('Hardware timestamps unavailable');
    const requested=Array.from(descriptor.requiredFeatures??[]);
    const requiredFeatures=Array.from(new Set([...requested,key]));
    globalThis.stageRequest={requested,requiredFeatures};
    return next({...descriptor,requiredFeatures});
  });
  const views=new WeakMap(),draws=new WeakMap();
  const spec=v=>{
    if(!v)return null;
    const t=views.get(v);
    return [t.format,t.width,t.height,t.sampleCount];
  };
  wrap(GPUTexture.prototype,'createView',(t,next,...args)=>{
    const v=next(...args);views.set(v,t);return v;
  });
  const cmd=GPUCommandEncoder.prototype;
  let active;
  wrap(cmd,'beginComputePass',(_,next,...args)=>{
    if(active)throw Error('Unexpected compute work');
    return next(...args);
  });
  wrap(cmd,'beginRenderPass',(_,next,d)=>{
    if(!active)return next(d);
    if(d.timestampWrites)throw Error('Native timestamps conflict');
    const {querySet,passes,offset}=active;
    if(passes.length>=2)throw Error('Additional render work');
    const begin=offset+2*passes.length;
    const pass=next({...d,timestampWrites:{querySet,beginningOfPassWriteIndex:begin,endOfPassWriteIndex:begin+1}});
    const targets=d.colorAttachments.map(a=>[spec(a.view),spec(a.resolveTarget)]);
    const info={targets,draws:[]};
    passes.push(info);
    draws.set(pass,info.draws);
    active.attachments.push({
      color:d.colorAttachments.map(a=>[a.loadOp,a.storeOp]),
      depth:spec(d.depthStencilAttachment?.view)
    });
    return pass;
  });
  const render=GPURenderPassEncoder.prototype,bundle=GPURenderBundleEncoder.prototype;
  for(const proto of [render,bundle]){
    for(const method of ['draw','drawIndexed']){
      wrap(proto,method,(encoder,next,n,instances=1,...args)=>{
        if(!draws.has(encoder))draws.set(encoder,[]);
        draws.get(encoder).push([n,instances]);
        return next(n,instances,...args);
      });
    }
    for(const name of ['drawIndirect','drawIndexedIndirect']){
      wrap(proto,name,()=>{throw Error('Unaccounted indirect geometry');});
    }
  }
  wrap(bundle,'finish',(encoder,next,...args)=>{
    const result=next(...args);
    draws.set(result,draws.get(encoder)??[]);
    return result;
  });
  wrap(render,'executeBundles',(encoder,next,bundles)=>{
    const list=Array.from(bundles);
    if(active)for(const b of list)draws.get(encoder).push(...draws.get(b));
    return next(list);
  });
  wrap(GPUQueue.prototype,'submit',(_,next,buffers)=>{
    if(active)active.submits++;
    return next(buffers);
  });
  globalThis.stageDraw=(querySet,offset,key)=>{
    const row=active={querySet,offset,passes:[],attachments:[],submits:0};
    try{app.draw(key);}finally{active=null;}
    return {passes:row.passes,attachments:row.attachments,submits:row.submits};
  };
}

// One query set covers all 112 frames. Resolve after the final fence. Both
// quality and diagnostic pages run this code. Only quality pages read pixels.
export async function trace(keys,check,w){
  const {device}=app,q=device.queue;
  if(!device.features.has('timestamp-query')||check!==!!globalThis.readOrbit)throw Error('Wrong page');
  // Initial frames have already used the application's first telemetry slot.
  // Postpone subsequent samples to avoid competing for the pass descriptor.
  if(globalThis.wl)wl.renderer.gpuSampleInterval=Number.MAX_SAFE_INTEGER;
  const count=4*keys.length,size=count*8;
  const querySet=device.createQuerySet({type:'timestamp',count});
  const resolve=device.createBuffer({size,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
  const mapped=device.createBuffer({size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  const frames=[],states=[],work=[];
  try{
    for(const [i,key] of keys.entries()){
      work.push(stageDraw(querySet,i*4,key));
      const shot=check?await readOrbit(device,w,w*9/16,app.hdr):null;
      const state=app.state();
      if(check)frames.push({...shot,state});
      states.push(state);
      if(i===15||i===keys.length-1||(i>=16&&(i-15)%8===0))await q.onSubmittedWorkDone();
    }
    const e=device.createCommandEncoder();
    e.resolveQuerySet(querySet,0,count,resolve,0);
    e.copyBufferToBuffer(resolve,0,mapped,0,size);
    q.submit([e.finish()]);
    await mapped.mapAsync(GPUMapMode.READ);
    const stamps=new BigUint64Array(mapped.getMappedRange());
    if(stamps.some(x=>!x))throw Error('Missing GPU timestamp');
    const ns=Array.from(stamps,v=>Number(v-stamps[0]));
    if(globalThis.errs?.length||globalThis.wl&&(wl.lost||wl.trap||wl.renderScale!==1||wl.renderer.errors.length))
      throw Error('Invalid frame or device');
    return {work,states,frames,ns,request:stageRequest};
  }finally{
    mapped.destroy();resolve.destroy();querySet.destroy();
  }
}
