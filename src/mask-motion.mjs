// A coverage plan describes the exact compiler result, not an additional
// Wasm section. Copies, absent tables and mixed results must be conservative.
// Neither index retains the program payload after the caller releases it.
const modules=new WeakMap(),descriptors=new WeakMap();
export function linkMaskPlans(wasm,meta,plans){
  if(!meta.scenes&&!plans[0])return;
  for(const plan of plans)if(plan){
    Object.freeze(plan.slots);
    Object.freeze(plan);
  }
  Object.freeze(plans);
  modules.set(wasm,plans);
  descriptors.set(meta,plans);
  return plans;
}

export function readMaskPlans(wasm,meta,plans){
  return plans&&modules.get(wasm)===plans&&descriptors.get(meta)===plans?plans:undefined;
}
