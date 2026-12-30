// One standalone export, also inlined before the application payload.
export async function openDevice(requiredLimits={},options={}){
  const optional=['timestamp-query','rg11b10ufloat-renderable'];
  const required=[...new Set(options.requiredFeatures??[])];
  const limits={...requiredLimits};
  const manifest={backend:'webgpu',phase:options.phase??'startup',
    secure:globalThis.isSecureContext??null,exposed:null,
    required:{features:required,limits},optional:{features:optional},adapter:null,device:null};
  if(options.lost)manifest.lost={reason:options.lost.reason??null,message:options.lost.message??''};
  const fail=(code,stage,message,extra={},cause)=>{
    const e=new Error(message,{cause});
    e.code=code;e.details={...manifest,stage,...extra};
    throw e;
  };
  const unavailable='WebGPU is not available in this browser';
  if(manifest.secure===false)fail('E_GPU_INSECURE','context',unavailable);
  let gpu;
  try{gpu=globalThis.navigator?.gpu;manifest.exposed=typeof gpu?.requestAdapter==='function';}
  catch(e){fail('E_GPU_UNAVAILABLE','access',e?.message??String(e),{},e);}
  if(!manifest.exposed)fail('E_GPU_UNAVAILABLE','api',unavailable);
  let adapter;
  try{adapter=await gpu.requestAdapter({powerPreference:'high-performance'});}
  catch(e){fail('E_GPU_ADAPTER','requestAdapter',e?.message??String(e),{reason:'rejected'},e);}
  if(!adapter)fail('E_GPU_ADAPTER','requestAdapter',unavailable,{reason:'unavailable'});
  const query=[...new Set([...required,...optional])];
  // Record the two sets separately. GPUSupportedLimits exposes attributes
  // on the prototype, and a device can grant less than its adapter offers.
  const keys=new Set([...Object.keys(limits),'maxTextureDimension2D','maxBufferSize',
    'maxStorageBufferBindingSize','maxStorageBuffersPerShaderStage','maxSampledTexturesPerShaderStage',
    'maxColorAttachments','maxColorAttachmentBytesPerSample','maxSamplersPerShaderStage','maxBindingsPerBindGroup']);
  function capabilities(owner){
    return {features:query.filter(k=>owner.features.has(k)),limits:Object.fromEntries([...keys].map(k=>{
      const n=owner.limits[k];
      return [k,Number.isFinite(n)?n:null];
    }))};
  }
  const alignment=k=>k==='minStorageBufferOffsetAlignment'||k==='minUniformBufferOffsetAlignment';
  function check(record,stage){
    for(const [name,count] of Object.entries(limits)){
      const actual=record.limits[name];
      if(actual===null||(alignment(name)?actual>count:actual<count))
        fail('E_GPU_LIMIT',stage,'Material requires '+name+' = '+count+', '+stage+' supports '+(actual??'unknown'),
          {name,requested:count,available:actual,comparison:alignment(name)?'<=':'>='});
    }
    const missing=required.filter(k=>!record.features.includes(k));
    if(missing.length)fail('E_GPU_FEATURE',stage,'Missing required GPU features: '+missing.join(', '),{missing});
  }
  manifest.adapter=capabilities(adapter);
  manifest.adapter.fallback=adapter.info?.isFallbackAdapter??adapter.isFallbackAdapter??null;
  check(manifest.adapter,'adapter');
  const requiredFeatures=manifest.adapter.features.slice();
  let dev;
  try{dev=await adapter.requestDevice({requiredFeatures,requiredLimits:limits});}
  catch(e){fail('E_GPU_DEVICE','requestDevice',e?.message??String(e),{reason:'rejected'},e);}
  if(!dev)fail('E_GPU_DEVICE','requestDevice',unavailable,{reason:'unavailable'});
  // A request can resolve with a device that is already lost. Subsequent
  // loss stays with the renderer, which owns lifetime and recovery.
  const lost=dev.lost;
  const loss=lost&&await Promise.race([lost,null]);
  if(loss)fail('E_GPU_LOST','requestDevice',loss.message||'GPU device lost',
    {reason:loss.reason??null,message:loss.message??''});
  try{
    manifest.device=capabilities(dev);
    check(manifest.device,'device');
  }catch(e){dev.destroy();throw e;}
  return {adapter,dev,capabilities:manifest};
}
