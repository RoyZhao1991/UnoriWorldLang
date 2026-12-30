// One library per physical GPUDevice. Keep this function self-contained:
// the command-line compute runner also embeds it without a module loader.
export function gpuPrograms(device,options={}){
  const devices=gpuPrograms.devices??=new WeakMap();
  const prior=devices.get(device);
  if(prior)return prior;
  const ua=options.userAgent??globalThis.navigator?.userAgent??'';
  // Desktop Chromium also advertises AppleWebKit. iOS browsers and embedded
  // WKWebViews need the guard even when their UA contains no Safari version.
  const webkit=/AppleWebKit\//.test(ua)&&
    (/iPhone|iPad|iPod/.test(ua)||!/Chrome\/|Chromium\/|Edg\/|OPR\//.test(ua));
  const limit=options.limit??(webkit?8:Infinity);
  const trace=options.trace;
  if(limit!==Infinity&&(!Number.isSafeInteger(limit)||limit<1))throw RangeError('invalid shader module reuse limit');
  let modules=new WeakMap(),closed=false;
  const stats={policy:options.limit!=null?'explicit':webkit?'webkit':'native',limit:limit===Infinity?null:limit,
    modules:0,rotations:0,peakUses:0,render:0,compute:0,pending:0,peakPending:0,failures:0};
  function live(){
    if(closed)throw Error('GPU program library is closed');
  }
  /*scenes:start*/// A linked renderer keeps a fixed observer for its whole lifetime.
  // All facades share this device's rotation budget, counters and shutdown.
  function scoped(trace){
  /*scenes:end*/function open(source,prior){
    if(!trace)return device.createShaderModule(source);
    const start=trace.clock();
    let handle;
    try{handle=device.createShaderModule(source);}
    catch(e){trace.module(source,start,null,prior,e);throw e;}
    trace.module(source,start,handle,prior);
    return handle;
  }
  function compilationInfo(module){
    if(!trace)return module.getCompilationInfo();
    const start=trace.clock();
    const failed=e=>{trace.validated(module,start,null,e);throw e;};
    try{
      return module.getCompilationInfo().then(result=>{
        trace.validated(module,start,result);
        return result;
      },failed);
    }catch(e){return failed(e);}
  }
  function createShaderModule(descriptor/*fragments:start*/,forecast/*fragments:end*/){
    live();
    // Engine descriptors are plain objects. Snapshot the hint sequence too,
    // retaining real pipeline-layout handles rather than cloning GPU objects.
    const source={...descriptor};
    if(source.compilationHints)source.compilationHints=Array.from(source.compilationHints,h=>({...h}));
    const module=open(source);
    modules.set(module,{source,current:module,uses:0/*fragments:start*/,index:0,
      plan:webkit&&limit!==Infinity&&forecast&&!source.compilationHints?forecast(limit):null/*fragments:end*/});
    stats.modules++;
    return module;
  }
  function reserve(module/*fragments:start*/,v,f/*fragments:end*/){
    const slot=modules.get(module);
    // A foreign module has no reconstructible descriptor. Preserve native
    // validation, including errors for a handle from a different device.
    if(!slot)return module;
    /*fragments:start*/let end;
    if(slot.plan){
      const i=slot.index,pair=slot.plan.pairs[i];
      if(!pair||!v?.entryPoint||v.entryPoint!==pair[0]||(f&&(f.module!==module||!f.entryPoint))||f?.entryPoint!==pair[1]){
        slot.plan=null;
        if(slot.short)slot.uses=limit;
      }else{
        end=slot.plan.windows[Math.floor(i/limit)];
        slot.index++;
      }
    }
    /*fragments:end*/if(slot.uses>=limit){
      /*fragments:start*/if(slot.plan){
        // A synchronous creation failure breaks the forecast even if
        // this particular window would have used the entire module.
        const plan=slot.plan,source=slot.source;
        slot.plan=null;
        slot.current=open(end?{...source,code:source.code.slice(0,end)}:source,module);
        slot.plan=plan;
        slot.short=!!end;
      }else /*fragments:end*/slot.current=open(slot.source,module);
      slot.uses=0;
      stats.rotations++;
      stats.modules++;
    }
    stats.peakUses=Math.max(stats.peakUses,++slot.uses);
    return slot.current;
  }
  function assign(d){
    // Reserve before submitting. Even a failed or still-pending compilation
    // can already have modified WebKit's internal module representation.
    if(d.compute){
      const module=reserve(d.compute.module);
      return module===d.compute.module?d:{...d,compute:{...d.compute,module}};
    }
    const v=d.vertex,f=d.fragment;
    const vm=reserve(v.module/*fragments:start*/,v,f/*fragments:end*/),fm=f?(f.module===v.module?vm:reserve(f.module)):null;
    if(vm===v.module&&(!f||fm===f.module))return d;
    const next={...d};
    if(vm!==v.module)next.vertex={...v,module:vm};
    if(f&&fm!==f.module)next.fragment={...f,module:fm};
    return next;
  }
  function pipeline(method,kind,async){
    return descriptor=>{
      live();
      stats[kind]++;
      stats.peakPending=Math.max(stats.peakPending,++stats.pending);
      let finish;
      try{
        const assigned=assign(descriptor);
        finish=trace?.pipeline(assigned,kind,async);
        const result=device[method](assigned);
        if(async)return result.then(value=>{stats.pending--;finish?.();return value;},
          finish?error=>{finish(error);return failed(error);}:failed);
        stats.pending--;
        finish?.();
        return result;
      }catch(error){finish?.(error);return failed(error);}
    };
  }
  function failed(error){
    stats.pending--;
    stats.failures++;
    throw error;
  }
  function close(){
    if(closed)return;
    closed=true;
    modules=new WeakMap();
    devices.delete(device);
  }
  // A query in this renderer cannot span more than the age of this page.
  // WebGPU permits discontinuities. In particular a missing beginning and
  // an absolute ending must not drive the quality controller or the P99.
  function duration(pair,now=performance.now()){
    const ms=Number(pair[1]-pair[0])/1e6;
    if(ms>=0&&ms<=now)return ms;
    trace?.discontinuity(pair,now);
    return null;
  }
  const api={createShaderModule,compilationInfo,close,duration,
    get closed(){return closed;},
    cache:trace?.cache,
    createRenderPipeline:pipeline('createRenderPipeline','render',false),
    createRenderPipelineAsync:pipeline('createRenderPipelineAsync','render',true),
    createComputePipeline:pipeline('createComputePipeline','compute',false),
    createComputePipelineAsync:pipeline('createComputePipelineAsync','compute',true),
    report:()=>({...stats,closed})};
  /*scenes:start*/return api;
  }
  const api=scoped(trace),close=api.close;
  if(options.scoped)api.scoped=scoped;
  /*scenes:end*/devices.set(device,api);
  device.lost?.then(close);
  return api;
}
