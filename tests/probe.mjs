// Test-only WebGPU instrumentation. Inject MEMORY before restart and PROBE after
// it. Passes can overlap on tile GPUs; charge only new elapsed time to each.
// Durations include gaps between passes, never copies preceding the first pass.
export const PROBE = '(' + function installProbe(){
  const dev=wl.renderer.device, Q=256;
  const qs=dev.createQuerySet({type:'timestamp',count:Q});
  const res=dev.createBuffer({size:Q*8,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
  const out=dev.createBuffer({size:Q*8,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  let c=null, passes, on=false, withCompute=false;
  const n=(k,v=1)=>{if(c)c[k]=(c[k]??0)+v};
  function wrap(C,k,f){
    const original=C.prototype[k];
    C.prototype[k]=function(...a){return f.call(this,original,a)};
  }
  for(const key of ['beginRenderPass','beginComputePass']) wrap(GPUCommandEncoder,key,function(o,[d={}]) {
    const compute=key==='beginComputePass';
    // Legacy reports address render passes by ordinal, ignoring dispatches.
    if(compute&&!withCompute)return o.call(this,d);
    n('passes');
    if(!compute&&!d.colorAttachments?.[0])n('depthOnly');
    if(on){
      const i=passes.length*2;
      if(i>=Q)throw Error('GPU probe exhausted its timestamp pairs');
      passes.push({label:d.label||'',compute,depthOnly:!compute&&!d.colorAttachments?.[0],ms:0});
      d={...d,timestampWrites:{querySet:qs,beginningOfPassWriteIndex:i,endOfPassWriteIndex:i+1}};
    }
    return o.call(this,d);
  });
  wrap(GPUQueue,'writeBuffer',function(o,a){
    const element=a[2].BYTES_PER_ELEMENT??1;
    n('uploads');n('uploadBytes',a[4]===undefined?a[2].byteLength-(a[3]??0)*element:a[4]*element);
    return o.apply(this,a);
  });
  wrap(GPURenderPassEncoder,'drawIndexed',function(o,a){
    n('draws');n('triangles',a[0]/3*(a[1]??1));return o.apply(this,a);
  });
  for(const [C,k,key] of [
    [GPURenderPassEncoder,'draw','fullscreenDraws'],[GPUTexture,'createView','views'],
    [GPUDevice,'createBindGroup','bindGroups'],[GPURenderPassEncoder,'setPipeline','stateSets'],
    [GPURenderPassEncoder,'setBindGroup','stateSets'],[GPUQueue,'submit','submits']
  ])wrap(C,k,function(o,a){n(key);return o.apply(this,a)});
  if(window.pipelineNames){
    for(const C of [GPURenderPassEncoder,GPUComputePassEncoder])wrap(C,'setPipeline',function(o,a){
      if(on&&(C===GPURenderPassEncoder||withCompute))passes.at(-1).label ||= pipelineNames.get(a[0]);
      return o.apply(this,a);
    });
  }
  window.probe={
    async frame({alpha=0,timed=true,compute=false}={}){
      withCompute=compute;
      const work=c={}, P=passes=[];
      on=timed;
      const t=performance.now();
      try{wl.frame(alpha)}finally{on=false;c=null}
      const cpuMs=performance.now()-t;
      if(!timed||!P.length){
        await dev.queue.onSubmittedWorkDone();
        return {work,cpuMs,gpuMs:0,passes:P};
      }
      // A dynamic texture's mip pyramid and the scene may submit separately.
      // Resolve once after *all* submissions, never at each encoder.finish().
      const e=dev.createCommandEncoder();
      e.resolveQuerySet(qs,0,P.length*2,res,0);
      e.copyBufferToBuffer(res,0,out,0,P.length*16);
      dev.queue.submit([e.finish()]);
      await out.mapAsync(GPUMapMode.READ);
      try{
        const v=new BigUint64Array(out.getMappedRange());
        let lo=v[0];
        for(let i=0;i<P.length;i++){
          if(!v[2*i]||v[2*i+1]<v[2*i])throw Error('invalid GPU timestamps at pass '+i);
          if(v[2*i]<lo)lo=v[2*i];
        }
        let last=lo;
        for(let i=0;i<P.length;i++){
          const end=v[2*i+1];
          if(end>last){P[i].ms=Number(end-last)/1e6;last=end}
        }
        return {work,cpuMs,gpuMs:Number(last-lo)/1e6,passes:P};
      }finally{out.unmap()}
    }
  };
} + ')()';
// Bytes of every live texture and buffer the renderer created; inject it, then restart the program. Tile-only attachments never reach memory on tile-based GPUs.
export const MEMORY = `(() => {
  const live = new Map(), owners = new WeakMap(), size = { 'rgba8unorm-srgb': 4, rg11b10ufloat: 4, rg16float: 4, rgba16float: 8, depth32float: 4, r8unorm: 1, r32float: 4, rgba8unorm: 4, bgra8unorm: 4 }, hook = (C, k, f) => { const o = C.prototype[k]; C.prototype[k] = function (...a) { return f.call(this, o, a); }; };
  hook(GPUDevice, 'createTexture', function (o, [d]) { const t = o.call(this, d); let bytes = 0; if (!size[t.format]) throw new Error('unknown size of ' + t.format); for (let m = 0; m < t.mipLevelCount; m++) bytes += Math.max(1, t.width >> m) * Math.max(1, t.height >> m) * t.depthOrArrayLayers * t.sampleCount * size[t.format]; owners.set(t,this); live.set(t, [d.usage & (GPUTextureUsage.TRANSIENT_ATTACHMENT ?? 0) ? 'tileOnlyBytes' : 'textureBytes', bytes]); return t; });
  hook(GPUDevice, 'createBuffer', function (o, [d]) { const b = o.call(this, d); owners.set(b,this); live.set(b, ['bufferBytes', d.size]); return b; });
  for (const C of [GPUTexture, GPUBuffer]) hook(C, 'destroy', function (o) { live.delete(this); return o.call(this); });
  hook(GPUDevice, 'destroy', function (o) { for (const obj of live.keys()) if(owners.get(obj)===this)live.delete(obj); return o.call(this); });
  window.memory = () => { const r = { textureBytes: 0, bufferBytes: 0, tileOnlyBytes: 0 }; for (const [k, v] of live.values()) r[k] += v; return r; };
})()`;
