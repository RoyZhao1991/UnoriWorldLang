// Used by both the early inline bootstrap and device-loss recovery.
export async function openDevice(requiredLimits={}){
  const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});
  if(!adapter)throw Error('WebGPU is not available in this browser');
  const requiredFeatures=['timestamp-query','rg11b10ufloat-renderable'].filter(f=>adapter.features.has(f));
  for(const [name,count] of Object.entries(requiredLimits)){
    if(adapter.limits[name]<count)throw Error('Material requires '+name+' = '+count+', adapter supports '+adapter.limits[name]);
  }
  const dev=await adapter.requestDevice({requiredFeatures,requiredLimits});
  return {adapter,dev};
}
