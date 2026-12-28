// Serialized as part of a test-only module. Only targets, compiled code and
// scalar state arrive over HTTP. Every dispatch must rebuild every chart.
export async function start(make,spec,createCompute,build,check){
  if(!crossOriginIsolated)throw Error('Isolated WebGPU page required');
  const {frames,inputs,slots}=spec,values=spec.values.map(Number);
  const targets=await Promise.all(frames.map(async(frame,i)=>{
    frame.parameters=frame.parameters.map(Number);
    const a=await fetch('/targets/'+i);
    const data=await a.arrayBuffer();
    if(!a.ok||data.byteLength!==inputs[1].count*16)throw Error('Invalid target data');
    return new Float32Array(data);
  }));
  const begin=performance.now(),canvas=document.querySelector('canvas');
  const app=await make(canvas,spec,createCompute);
  const {device}=app,{vendor,architecture,isFallbackAdapter}=device.adapterInfo;
  const errors=[],padded=new Float32Array(inputs[0].count*4);
  device.addEventListener('uncapturederror',e=>errors.push(e.error.message));
  device.lost.then(()=>errors.push('Device lost'));
  const sha=async a=>new Uint8Array(await crypto.subtle.digest('SHA-256',a)).toHex();
  const wait=()=>device.queue.onSubmittedWorkDone();
  async function read(index){
    const a=await app.read();
    if(!(a instanceof Float32Array)||a.length!==spec.output.count*4)throw Error('Invalid output');
    if(index!==undefined){
      const res=await fetch('/output/'+index,{method:'POST',body:a});
      if(!res.ok)throw Error('Output capture failed');
    }
    return sha(a);
  }
  async function rebuild(i){
    const {parameters,domain,config}=frames[i],args=values.slice();
    for(let j=0;j<slots.length;j++)args[slots[j]]=parameters[j];
    const raw=await build.parallel(0,args,domain,config);
    if(!(raw instanceof Float32Array)||!raw.length||raw.length>padded.length)throw Error('Invalid chart data');
    padded.set(raw);padded.fill(0,raw.length);
    return raw;
  }
  function run(i){
    app.upload(0,padded);app.upload(1,targets[i]);app.dispatch();
  }
  await rebuild(0);run(0);await wait();
  const first=performance.now()-begin;
  const warm=performance.now();
  for(let i=1;i<frames.length;i++){await rebuild(i);run(i);await wait();}
  const warmup=performance.now()-warm;
  window.live={pool:build.stats,rebuild,run,read,wait,errors};
  const trace={};
  if(check){
    trace.allocations=orbitBytes();
    trace.frames=[];
    for(const [i,{t}] of frames.entries()){
      const p=GPUComputePassEncoder.prototype,q=GPUQueue.prototype;
      const dispatch=p.dispatchWorkgroups,write=q.writeBuffer;
      const dispatches=[],writes=[],raw=await rebuild(i);
      // Compare each byte to the synchronous browser builder before accepting it.
      const {domain,config,parameters}=frames[i],args=values.slice();
      for(let j=0;j<slots.length;j++)args[slots[j]]=parameters[j];
      if(await sha(raw)!==await sha(build(0,args,domain,config)))throw Error('Partition changed atlas');
      p.dispatchWorkgroups=function(x,y=1,z=1){
        dispatches.push([x,y,z]);return dispatch.call(this,x,y,z);
      };
      // Hash the bytes actually supplied to WebGPU, including any copies
      // made by the renderer, before the caller can mutate its source.
      q.writeBuffer=function(buffer,offset,a,start=0,n){
        const stride=a.BYTES_PER_ELEMENT??1;
        const bytes=n===undefined?a.byteLength-start*stride:n*stride;
        const view=new Uint8Array(a.buffer??a,(a.byteOffset??0)+start*stride,bytes);
        writes.push(sha(view).then(hash=>({offset,bytes,size:buffer.size,hash})));
        return write.apply(this,arguments);
      };
      try{run(i);await wait();}
      finally{p.dispatchWorkgroups=dispatch;q.writeBuffer=write;}
      const uploads=(await Promise.all(writes)).sort((a,b)=>b.bytes-a.bytes);
      trace.frames.push({t,rawBytes:raw.byteLength,raw:await sha(raw),table:await sha(padded),
        targets:await sha(targets[i]),output:await read(check==='capture'?i:undefined),uploads,dispatches});
      if(check==='compare'||check==='capture'){
        const res=await fetch('/compare/'+i,{method:'POST',body:raw});
        if(!res.ok)throw Error('Chart comparison failed');
      }
    }
  }
  return {trace,errors,first,warmup,pool:build.stats,cores:navigator.hardwareConcurrency,version:app.version,device:{vendor,architecture,isFallbackAdapter,agent:navigator.userAgent}};
}
