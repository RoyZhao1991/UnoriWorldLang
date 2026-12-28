// Browser-only adapters for a solver emitted by the language compiler.
// All three receive the same vec4 records in the same order. Only the
// official renderer APIs submit work; no rendering enters the measurement.
export async function world(canvas,spec,createCompute){
  const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
  const device=await adapter.requestDevice();
  const g=await createCompute(device,spec.plan,null,false,[0]);
  return {device,version:'WorldLang',
    upload(i,a){g.write(spec.inputs[i].name,a);},
    dispatch(){g.frame(0);},
    read(){return g.read(spec.output.name);}
  };
}

export async function babylon(canvas,spec){
  const [{WebGPUEngine},{ComputeShader},{StorageBuffer}]=await Promise.all([
    import('/@babylonjs/core/Engines/webgpuEngine.js'),
    import('/@babylonjs/core/Compute/computeShader.js'),
    import('/@babylonjs/core/Buffers/storageBuffer.js'),
    import('/@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader.js')
  ]);
  const engine=new WebGPUEngine(canvas,{antialias:false,powerPreference:'high-performance',enableAllFeatures:false});
  await engine.initAsync();
  if(!engine.getCaps().supportComputeShaders)throw Error('Babylon.js WebGPU compute required');
  const {inputs,output,bindings,plan:{jobs:[job]}}=spec;
  const bindingsMapping=Object.fromEntries(bindings.map((name,i)=>[name,{group:0,binding:i+1}]));
  const allocate=b=>new StorageBuffer(engine,b.count*16,undefined,b.name);
  const buffers=inputs.map(allocate);
  const pair=[0,1].map(()=>{
    const dst=allocate(output);
    const shader=new ComputeShader(job.name,engine,{computeSource:job.code},{entryPoint:'run',bindingsMapping});
    [dst,...buffers].forEach((b,i)=>shader.setStorageBuffer(bindings[i],b));
    return {shader,dst};
  });
  const deadline=performance.now()+30000;
  while(!pair.every(({shader})=>shader.isReady())){
    if(performance.now()>deadline)throw Error('Babylon.js shader timeout');
    await new Promise(ok=>setTimeout(ok,5));
  }
  let index=0;
  return {device:engine._device,version:WebGPUEngine.Version,
    upload(i,a){buffers[i].update(a);},
    dispatch(){
      index^=1;
      const {shader}=pair[index];
      if(!shader.dispatch(job.groups,1,1))throw Error('Babylon.js dispatch failed');
      shader.fastMode=true;
      engine.flushFramebuffer();
    },
    read(){return pair[index].dst.read(0,output.count*16,new Float32Array(output.count*4),true);}
  };
}

export async function three(canvas,spec){
  const {WebGPURenderer,StorageBufferAttribute,REVISION:version,TSL}=await import('/three/build/three.webgpu.js');
  const renderer=new WebGPURenderer({canvas,antialias:false,powerPreference:'high-performance'});
  await renderer.init();
  if(!renderer.backend.isWebGPUBackend)throw Error('Three.js WebGPU backend required');
  const {inputs,output,bindings,tsl,plan:{jobs:[job]}}=spec;
  const allocate=b=>new StorageBufferAttribute(b.count,4);
  const buffers=inputs.map(allocate);
  const nodes=buffers.map((b,i)=>TSL.storage(b,'vec4',b.count).setName(bindings[i+1]).toReadOnly());
  const pair=[0,1].map(()=>{
    const dst=allocate(output);
    const write=TSL.storage(dst,'vec4',dst.count).setName(bindings[0]);
    const lib=TSL.wgsl(tsl.lib,[write,...nodes]);
    const run=TSL.wgslFn(tsl.entry,[lib]);
    const kernel=TSL.compute(run(TSL.globalId),job.groups*tsl.size,[tsl.size]);
    return {dst,kernel};
  });
  let index=0;
  return {device:renderer.backend.device,version,
    upload(i,a){buffers[i].array.set(a);buffers[i].needsUpdate=true;},
    dispatch(){index^=1;renderer.compute(pair[index].kernel);},
    async read(){return new Float32Array(await renderer.getArrayBufferAsync(pair[index].dst));}
  };
}
