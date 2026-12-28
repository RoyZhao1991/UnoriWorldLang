// Attachment lifetime + immutable command planning. Bundle identities are
// local to a size/device generation. Buffer contents change on every draw.
export function supports(meta){
  return !!(meta.sky&&meta.emptyDepth&&meta.cinema&&meta.output!=='direct'&&meta.output!=='mixed'&&
    !meta.materials.length&&!meta.batches.length&&!meta.cloud&&!meta.reflection&&!meta.rayShader&&
    !meta.patches&&!meta.presentation&&!meta.nStatic&&!meta.layout.fog_regions);
}

export function recorded(device,target,key,pass,format,samples,pipeline,first,second){
  let cached=target[key];
  if(!cached||cached.pipeline!==pipeline||cached.first!==first||cached.second!==second||
     cached.format!==format||cached.samples!==samples){
    const encoder=device.createRenderBundleEncoder({colorFormats:[format],sampleCount:samples});
    encoder.setPipeline(pipeline);
    encoder.setBindGroup(0,first);
    if(second)encoder.setBindGroup(1,second);
    encoder.draw(3);
    cached=target[key]={pipeline,first,second,format,samples,list:[encoder.finish()]};
  }
  pass.executeBundles(cached.list);
}

export function lower(stock,html){
  if(!supports(stock.meta))return {html};
  const original=html;
  // Patch only the known unminified JS packaging ABI. Do not edit shaders,
  // wasm, arithmetic, resource contents, frame progression or queue fences.
  const anchors=[
    ['const msUsage=refracts||cinema?0:(X.TRANSIENT_ATTACHMENT??0);',
     'const msUsage=refracts||(cinema&&!skyOnly)?0:(X.TRANSIENT_ATTACHMENT??0);'],
    ['const skyState = { depthStencil: skyOnly?undefined:',
     recorded.toString()+'\n  const skyState = { depthStencil: skyOnly?undefined:'],
    ['if(clip)p.setScissorRect(...clip);',
     'if(skyOnly&&!clip&&!layer&&!deep&&!reuse&&!active.length&&!blended.length&&!r.clouds.length){'+
     'recorded(dev,T,"opaqueCommands",p,rgb,ms.count,skyPipe,data,T.primary);'+
     '}else{if(clip)p.setScissorRect(...clip);'],
    ['p.draw(3);\n      }\n      for(let i=0;i<active.length;i++){',
     'p.draw(3);\n      }}\n      for(let i=0;i<active.length;i++){'],
    ['run(T.grade,gradeRect);',
     'if(skyOnly&&!gradeRect&&T.grade.length<=4){const q=begin(T.grade[0]);'+
     'recorded(dev,T,"displayCommands",q,preview&&previewP?sdrFormat:fmt,1,T.grade[1],T.grade[2],T.grade[3]);'+
     'q.end();}else run(T.grade,gradeRect);']
  ];
  for(const [key,replacement] of anchors){
    if(!html.includes(key)||html.lastIndexOf(key)!==html.indexOf(key))return {html:original};
    html=html.replace(key,()=>replacement);
  }
  return {html,plan:{kind:'pass-local multisample attachment and render bundles',bundles:['opaque','display']}};
}

// Only in qualification pages. Check the live attachment flags and both
// executions on each actual frame before the pixel observer reads them.
export function verifyCommands(){
  const views=new WeakMap(),mapped=new WeakMap();
  const wrap=(proto,method,run)=>{
    const old=proto[method];
    proto[method]=function(...args){return run(this,old.bind(this),...args);};
  };
  wrap(GPUTexture.prototype,'createView',(t,make,...args)=>{
    const view=make(...args);views.set(view,t);return view;
  });
  wrap(GPUCommandEncoder.prototype,'beginRenderPass',(_,begin,d)=>{
    const p=begin(d);mapped.set(p,d.colorAttachments[0]);return p;
  });
  const calls=[];
  wrap(GPURenderPassEncoder.prototype,'executeBundles',(pass,run,list)=>{
    const a=mapped.get(pass),tex=views.get(a.view);
    if(list.length!==1)throw Error('expected one draw bundle');
    if(tex.sampleCount>1){
      if(tex.usage!==(GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TRANSIENT_ATTACHMENT)||
        a.loadOp!=='clear'||a.storeOp!=='discard'||!a.resolveTarget)throw Error('unexpected MSAA lifetime');
    }
    calls.push(tex.sampleCount);
    return run(list);
  });
  const read=globalThis.readOrbit;
  globalThis.readOrbit=(...args)=>{
    if(calls.length<2||calls.at(-2)!==4||calls.at(-1)!==1)throw Error('missing render bundles');
    calls.length=0;
    return read(...args);
  };
}
