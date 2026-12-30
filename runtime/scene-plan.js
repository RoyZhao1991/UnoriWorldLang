const mib=1048576;
export const worldCap=m=>m.universe?.budgetMB==null?null:size(Math.floor(m.universe.budgetMB*mib));
export const alignment=k=>k==='minUniformBufferOffsetAlignment'||k==='minStorageBufferOffsetAlignment';
export const size=n=>{if(!Number.isSafeInteger(n)||n<=0)throw RangeError('Invalid scene budget');return n;};


/*scenecompile:start*/export function scenePlan(programs,options={}){
  if(!Array.isArray(programs)||!programs.length)throw TypeError('Expected program descriptors');
  const costs=[],copies=[];
  const limits={},features=new Set();
  const post={enabled:false,dof:false,reflection:false,volumes:false,fog:false,fields:false};
  for(const {meta,deviceRequest} of programs){
    for(const [key,n] of Object.entries(meta.requiredLimits??{})){
      size(n);
      const pick=alignment(key)?Math.min:Math.max;
      limits[key]=pick(limits[key]??n,n);
    }
    for(const name of deviceRequest?.requiredFeatures??[])features.add(name);
    // Sum WorldLang's existing per-world budget hints. This is a software
    // ceiling on accounted allocations, not a measured device heap size.
    costs.push(worldCap(meta)??512*mib);
    post.fields||=!!meta.fields;
    if(meta.textures?.length)post.images=true;
    let cost=0;
    if(meta.output!=='direct'){
      post.enabled=true;
      post.dof||=!!meta.dof;
      post.reflection||=!!meta.materials?.some(m=>m.reflect);
      post.volumes||=!!meta.layout?.proxy_rays;
      post.fog||=!!meta.layout?.fog_regions;
      if(meta.batches?.length)cost+=32*32*2;
      if(meta.lightGrid)cost+=meta.lightGrid.reduce((a,b)=>a*size(b),4)*(meta.transport?2:1);
    }
    copies.push(cost);
  }
  // A transaction holds one visible and one staging lease. Budget for the
  // largest legal overlap, independent of which program happens to open first.
  const bound=values=>values.sort((a,b)=>b-a).slice(0,options.concurrent??values.length).reduce((a,b)=>a+b,0);
  const envelope=size(bound(costs)),requested=options.bytes==null?null:size(options.bytes);
  return {limits,requiredFeatures:[...features],post,envelope,requested,limit:Math.min(envelope,requested??envelope),
    hostLimit:size(options.hostBytes??Math.max(1,bound(copies))),automatic:{device:options.bytes==null,host:options.hostBytes==null}};
}/*scenecompile:end*/

export function unsupportedScene(m){
  const reasons=['cinema','patches','rigs','cloud','compute','residency',
    'presentation','transparent','imprints'].filter(k=>m[k]);
  const images=Array.isArray(m.textures)&&m.textures.length&&m.textures.every(t=>t.kind==='image');
  if(m.textures&&!images)reasons.push('textures');
  if(m.texturePages?.length&&!images)reasons.push('texturePages');
  if(m.cells?.length)reasons.push('cells');
  if(!m.batches?.length)reasons.push('no 3D batches');
  return reasons;
}
