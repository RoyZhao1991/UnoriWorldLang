// Diagnostics only. No shader, binding, geometry, attachment or sample edits.
// Install before the common distance-resolve hook so nested passes are visible.
export const modes={
  plain:{telemetry:true},
  quiet:{},
  enabled:{feature:true},
  hooks:{feature:true,observe:true},
  full:{feature:true,stamps:'all'},
  bounds:{feature:true,stamps:'edges'},
  calls:{feature:true,stamps:'edges',trace:true},
  early:{feature:true,stamps:'edges',early:true},
  paired:{feature:true,stamps:'edges',early:true,depth:2},
  batch:{feature:true,stamps:'edges',early:true,batch:8},
  bracket:{feature:true,stamps:'edges',pre:true}
};
export function install(cfg){
  const adapter=GPUAdapter.prototype,request=adapter.requestDevice;
  adapter.requestDevice=function(desc={}){
    const required=new Set(desc.requiredFeatures);
    required.add('timestamp-query');
    return request.call(this,{...desc,requiredFeatures:[...required]});
  };
  if(!cfg.stamps&&!cfg.observe)return;
  const now=performance.now.bind(performance);
  let row=null,set;
  globalThis.mark=(r,q)=>{row=r;set=q;};
  const queue=GPUQueue.prototype,submit=queue.submit;
  queue.submit=function(commands){
    if(!row)return submit.call(this,commands);
    const start=now();
    const result=submit.call(this,commands);
    const end=now();
    if(!row.submitCount)row.firstSubmit=start;
    row.lastSubmit=start;row.returned=end;row.submitTime+=end-start;
    row.submitCount++;
    return result;
  };
  const encoder=GPUCommandEncoder.prototype,begin=encoder.beginRenderPass;
  encoder.beginRenderPass=function(desc){
    if(!row)return begin.call(this,desc);
    if(desc.timestampWrites)throw Error('Probe would replace an active timestamp');
    const pass=row.passes++;
    if(!cfg.stamps)return begin.call(this,desc);
    if(cfg.stamps==='all'){
      const index=row.query+2*pass;
      return begin.call(this,{...desc,timestampWrites:{querySet:set,
        beginningOfPassWriteIndex:index,endOfPassWriteIndex:index+1}});
    }
    if(pass!==0&&pass!==row.expected-1)return begin.call(this,desc);
    const t={querySet:set};
    if(!pass)t.beginningOfPassWriteIndex=row.query;
    if(pass===row.expected-1)t.endOfPassWriteIndex=row.query+1;
    return begin.call(this,{...desc,timestampWrites:t});
  };
  if(!cfg.trace)return;
  const canvas=GPUCanvasContext.prototype,current=canvas.getCurrentTexture;
  canvas.getCurrentTexture=function(){
    if(!row)return current.call(this);
    const a=now(),t=current.call(this);
    row.canvasTime+=now()-a;row.canvasCount++;
    return t;
  };
  const write=queue.writeBuffer;
  queue.writeBuffer=function(...args){
    if(!row)return write.apply(this,args);
    const a=now(),result=write.apply(this,args);
    row.writeTime+=now()-a;row.writes++;
    const [,,src,offset=0,size]=args,unit=src.BYTES_PER_ELEMENT??1;
    row.bytes+=size===undefined?src.byteLength-unit*offset:size*unit;
    return result;
  };
  const dev=GPUDevice.prototype;
  for(const k of ['createRenderPipeline','createRenderPipelineAsync','createBindGroup','createBuffer','createTexture']){
    const call=dev[k];
    dev[k]=function(...args){
      if(row)row[k]=(row[k]??0)+1;
      return call.apply(this,args);
    };
  }
}

// Each row keeps the unmodified sample index. The calibration is a separate
// prefix/suffix outside the scene, using a fresh offscreen target. Its timestamps
// share the exact device and query set. There is no CPU/GPU epoch assumption.
export async function measure(inputs,expected,cfg){
  const {device,draw,state}=app;
  const queue=device.queue,now=performance.now.bind(performance);
  const renderer=globalThis.wl?.renderer,cadence=renderer?.gpuSampleInterval;
  const context=document.querySelector('canvas').getContext('webgpu').getConfiguration();
  const output={alphaMode:context.alphaMode,format:context.format,colorSpace:context.colorSpace};
  const samples=[],controls=[],states=[],pending=[],groups=[];
  const pre=cfg.pre?32:0,post=cfg.stamps?32:0,step=cfg.stamps==='all'?2*expected:2;
  const count=(pre+post)*2+step*inputs.length;
  const U=GPUBufferUsage;
  let set,tmp,dst,neutral,stamps;
  if(cfg.stamps){
    set=device.createQuerySet({type:'timestamp',count});
    tmp=device.createBuffer({size:count*8,usage:U.QUERY_RESOLVE|U.COPY_SRC});
    dst=device.createBuffer({size:count*8,usage:U.COPY_DST|U.MAP_READ});
    neutral=device.createTexture({size:[64,64],format:'rgba8unorm',usage:GPUTextureUsage.RENDER_ATTACHMENT});
  }
  let anchor;
  async function markers(n,start,phase){
    if(!n)return;
    if(!anchor){
      const m=device.createShaderModule({code:"@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{let uv=vec2f(f32((i<<1u)&2u),f32(i&2u));return vec4f(uv*2.-1.,0.,1.);}@fragment fn fs()->@location(0) vec4f{return vec4f(.1,.2,.3,1.);}"});
      anchor=await device.createRenderPipelineAsync({layout:'auto',vertex:{module:m,entryPoint:'vs'},fragment:{module:m,entryPoint:'fs',targets:[{format:'rgba8unorm'}]}});
    }
    const view=neutral.createView();
    for(let i=0;i<n;i++){
      const query=start+2*i;
      const encoder=device.createCommandEncoder();
      const pass=encoder.beginRenderPass({
        colorAttachments:[{view,loadOp:'clear',clearValue:[.1,.2,.3,1],storeOp:'store'}],
        timestampWrites:{querySet:set,beginningOfPassWriteIndex:query,endOfPassWriteIndex:query+1}
      });
      pass.setPipeline(anchor);pass.draw(3);pass.end();
      const list=[encoder.finish()],firstSubmit=now();
      queue.submit(list);
      const returned=now();
      await queue.onSubmittedWorkDone();
      const end=now();
      controls.push({phase,i,query,firstSubmit,returned,end});
    }
  }
  function read(s){
    const a=now();
    const value=state();
    s.stateStart=a;s.stateEnd=now();
    states.push(value);
  }
  const before=renderer?.gpuTimes.length??0;
  try{
    if(renderer&&!cfg.telemetry)renderer.gpuSampleInterval=Infinity;
    if(pre)await markers(pre,0,'pre');
    const batch=cfg.batch??1;
    let group;
    for(let i=0;i<inputs.length;i++){
      const s={i,passes:0,expected,query:pre*2+step*i,
        submitTime:0,submitCount:0,canvasCount:0,canvasTime:0,writes:0,writeTime:0,bytes:0};
      samples.push(s);
      if(!(i%batch)){group={start:i};groups.push(group);}
      if(cfg.stamps||cfg.observe)mark(s,set);
      s.begin=now();
      draw(inputs[i]);
      s.sent=now();
      if(cfg.stamps||cfg.observe){
        mark(null,null);
        if(s.passes!==expected||!s.submitCount)throw Error('Work mismatch at '+i);
      }
      if((i+1)%batch){read(s);continue;}
      group.last=i;
      s.fenceStart=now();
      const done=queue.onSubmittedWorkDone();
      s.fenceSent=now();
      if(cfg.early)read(s);
      if(cfg.depth){
        // Keep at most two simultaneous frames. Attach each callback at
        // submission so end is not the time at which an old promise is polled.
        pending.push(done.then(()=>{s.end=now();}));
        if(pending.length===cfg.depth)await pending.shift();
      }else{
        await done;
        s.end=now();
      }
      if(!cfg.early)read(s);
    }
    if(pending.length)await Promise.all(pending);
    const after=renderer?.gpuTimes.length??0;
    if(post)await markers(post,pre*2+step*inputs.length,'post');
    if(set){
      const e=device.createCommandEncoder();
      e.resolveQuerySet(set,0,count,tmp,0);
      e.copyBufferToBuffer(tmp,0,dst,0,count*8);
      queue.submit([e.finish()]);
      await dst.mapAsync(GPUMapMode.READ);
      const t=new BigUint64Array(dst.getMappedRange());
      stamps=Array.from(t,x=>Number(x-t[0]));
      dst.unmap();
    }
    if(renderer&&(wl.trap||wl.lost||wl.renderScale!==1))throw Error('WorldLang render failure');
    return {samples,controls,states,groups,step,stamps,before,after,output,
      contracts:globalThis.contractCount,errors:globalThis.errs??renderer?.errors??[]};
  }finally{
    if(cfg.stamps||cfg.observe)mark(null,null);
    if(renderer)renderer.gpuSampleInterval=cadence;
    tmp?.destroy();dst?.destroy();neutral?.destroy();set?.destroy();
  }
}
