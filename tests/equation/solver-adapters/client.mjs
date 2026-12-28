// On the validation page only, observe each upload and dispatch at the
// device boundary. Neither observers nor readbacks run in the timed loop.
export async function startPeer(make,spec,createCompute,check){
  if(!crossOriginIsolated)throw Error('Isolated page required');
  const payload=await Promise.all(spec.bytes.map(async(n,i)=>{
    const response=await fetch('/input/'+i);
    if(!response.ok)throw Error('Missing input '+i);
    const data=await response.arrayBuffer();
    if(data.byteLength!==n)throw Error('Wrong input size');
    return new Float32Array(data);
  }));
  const values=spec.frames.map(row=>row.map(i=>payload[i]));
  const dynamic=spec.inputs.flatMap((b,i)=>b.resident?[]:[i]);
  const start=performance.now();
  const app=await make(document.querySelector('canvas'),spec,createCompute);
  const {device}=app,{vendor,architecture,isFallbackAdapter}=device.adapterInfo;
  const errors=[];
  device.addEventListener('uncapturederror',e=>errors.push(e.error.message));
  device.lost.then(()=>errors.push('Device lost'));
  for(const [i,b] of spec.inputs.entries())if(b.resident)app.upload(i,values[0][i]);
  const run=k=>{
    const row=values[k%values.length];
    for(const i of dynamic)app.upload(i,row[i]);
    app.dispatch();
  };
  const wait=()=>device.queue.onSubmittedWorkDone();
  const read=async()=>{
    const a=await app.read();
    if(!(a instanceof Float32Array)||a.length!==spec.output.count*4)throw Error('Invalid output');
    return new Uint8Array(await crypto.subtle.digest('SHA-256',a)).toHex();
  };
  run(0);await wait();
  const first=performance.now()-start;
  // Materialize both alternating output bindings before the validation pass.
  run(0);await wait();
  window.solver={run,wait,read,errors};
  const trace={};
  if(check){
    trace.allocations=orbitBytes();
    trace.frames=[];
    for(let i=0;i<values.length;i++){
      const p=GPUComputePassEncoder.prototype,q=GPUQueue.prototype;
      const dispatch=p.dispatchWorkgroups,write=q.writeBuffer;
      const dispatches=[];
      let bytes=0;
      p.dispatchWorkgroups=function(x,y=1,z=1){
        dispatches.push([x,y,z]);return dispatch.call(this,x,y,z);
      };
      q.writeBuffer=function(buffer,offset,a,start=0,n){
        const stride=a.BYTES_PER_ELEMENT??1;
        bytes+=n===undefined?a.byteLength-start*stride:n*stride;
        return write.apply(this,arguments);
      };
      try{run(i);await wait();}
      finally{p.dispatchWorkgroups=dispatch;q.writeBuffer=write;}
      trace.frames.push({bytes,dispatches,digest:await read()});
    }
  }
  return {trace,errors,first,version:app.version,device:{vendor,architecture,isFallbackAdapter,agent:navigator.userAgent}};
}

export async function measure(settings,reverse){
  const {run,read,wait,errors}=window.solver;
  const {states,batch,rounds}=settings;
  for(let i=0;i<states;i++)run(i);
  await wait();
  const before=await read(),blocks=[];
  for(const block of reverse?[batch,1]:[1,batch]){
    const samples=[];
    // Both tests execute a whole number of input cycles. This keeps their
    // frame distribution identical even when states and batch are coprime.
    const n=block===1?states*rounds:states*settings.batchCycles;
    for(let j=0;j<n;j++){
      const t=performance.now();
      for(let k=0;k<block;k++)run(j*block+k);
      const submitted=performance.now();
      await wait();
      samples.push([Math.round((submitted-t)*1000),Math.round((performance.now()-t)*1000)]);
    }
    blocks.push({block,samples,after:await read()});
  }
  return {before,blocks,errors};
}
