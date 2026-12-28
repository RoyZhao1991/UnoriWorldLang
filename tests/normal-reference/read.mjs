// Two NormalGradient records of three padded vectors per input.
export async function read(code,values,count){
  const device=wl.renderer.device,G=GPUBufferUsage;
  const module=device.createShaderModule({code});
  const info=await module.getCompilationInfo();
  for(const m of info.messages)if(m.type==='error')throw Error(m.message);
  const pipe=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'compare'}});
  const size=count*2*48;
  const a=device.createBuffer({size:values.length*4,usage:G.STORAGE|G.COPY_DST});
  const b=device.createBuffer({size,usage:G.STORAGE|G.COPY_SRC});
  const r=device.createBuffer({size,usage:G.COPY_DST|G.MAP_READ});
  try{
    device.queue.writeBuffer(a,0,new Float32Array(values));
    const enc=device.createCommandEncoder(),pass=enc.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(0,device.createBindGroup({layout:pipe.getBindGroupLayout(0),
      entries:[a,b].map((buffer,binding)=>({binding,resource:{buffer}}))}));
    pass.dispatchWorkgroups(count);
    pass.end();
    enc.copyBufferToBuffer(b,0,r,0,size);
    device.queue.submit([enc.finish()]);
    await r.mapAsync(GPUMapMode.READ);
    const rows=Array.from(new Float32Array(r.getMappedRange()));
    r.unmap();
    if(!rows.every(Number.isFinite)||wl.lost||wl.trap)throw Error('invalid sample');
    return {rows,adapter:wl.world.metrics().adapter,browser:navigator.userAgent};
  }finally{r.destroy();b.destroy();a.destroy();}
}
