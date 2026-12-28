// Observational copy of the original main pass into a raw readback buffer.
// Re-render using the same device objects without updating any input buffer.
export function install(mode='serial',iterations=5,phase='dynamic'){
  const gp=GPUDevice.prototype,vp=GPUTexture.prototype,cp=GPUCommandEncoder.prototype;
  const pp=GPURenderPassEncoder.prototype,qp=GPUQueue.prototype;
  const textures=new WeakMap(),views=new WeakMap(),commands=new WeakMap(),captures=new WeakMap();
  const make=gp.createTexture,view=vp.createView,begin=cp.beginRenderPass,finish=cp.finish,submit=qp.submit;
  const objectId=new WeakMap(),pipelines=new WeakMap(),events=[];
  let next=0,last,enabled=true,inside=false,armed=phase==='boot',challenge=null;
  globalThis.armReplay=()=>{armed=true;return true;};
  const id=o=>{if(!objectId.has(o))objectId.set(o,++next);return objectId.get(o);};
  for(const method of ['createRenderPipeline','createRenderPipelineAsync']){
    const create=gp[method];
    gp[method]=function(descriptor){
      const result=create.call(this,descriptor);
      const register=p=>{pipelines.set(p,{async:method.endsWith('Async'),order:next+1});id(p);};
      if(method.endsWith('Async'))result.then(register);else register(result);
      return result;
    };
  }
  gp.createTexture=function(t){
    if(t.format==='rg16float'&&(t.sampleCount??1)===1)t={...t,usage:t.usage|GPUTextureUsage.COPY_SRC};
    const tex=make.call(this,t);textures.set(tex,this);return tex;
  };
  vp.createView=function(...args){const v=view.apply(this,args);views.set(v,this);return v;};
  cp.beginRenderPass=function(desc){
    const p=begin.call(this,desc);
    if(enabled&&!inside){
      const [a,b]=desc.colorAttachments??[],hdr=views.get(a?.resolveTarget),depth=views.get(b?.resolveTarget);
      if(hdr?.format==='rg11b10ufloat'&&depth?.format==='rg16float'&&desc.depthStencilAttachment){
        const settings={colorAttachments:desc.colorAttachments.map(row=>({...row})),
          depthStencilAttachment:{...desc.depthStencilAttachment}};
        const tape={hdr,depth,settings,calls:[],encoder:this};
        captures.set(p,tape);captures.set(this,tape);
      }
    }
    return p;
  };
  for(const method of ['setPipeline','setVertexBuffer','setIndexBuffer','setBindGroup',
      'setViewport','setScissorRect','setBlendConstant','setStencilReference',
      'draw','drawIndexed','drawIndirect','drawIndexedIndirect','executeBundles']){
    const call=pp[method];
    pp[method]=function(...args){
      const tape=captures.get(this);
      if(tape)tape.calls.push([method,args.map(x=>ArrayBuffer.isView(x)||Array.isArray(x)?x.slice():x)]);
      return call.apply(this,args);
    };
  }
  cp.finish=function(...args){
    const cmd=finish.apply(this,args);
    const tape=captures.get(this);
    if(tape)commands.set(cmd,tape);
    return cmd;
  };
  function describe({settings,calls}){
    function value(x){
      if(Array.isArray(x)||ArrayBuffer.isView(x))return Array.from(x,value);
      if(x===null||typeof x!=='object')return x;
      return id(x);
    }
    const target=v=>{
      const t=views.get(v);
      return [id(t),t.format,t.width,t.height,t.sampleCount];
    };
    const d=settings.depthStencilAttachment;
    return {
      colors:settings.colorAttachments.map(a=>[target(a.view),target(a.resolveTarget),a.loadOp,a.storeOp]),
      depth:[target(d.view),d.depthLoadOp,d.depthClearValue],
      bindings:calls.map(([key,args])=>[key,...args.map(value)]),
      pipelines:calls.filter(([k])=>k==='setPipeline').map(([,args])=>pipelines.get(args[0])??null)
    };
  }
  const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    b=>b.toString(16).padStart(2,'0')).join('');
  function prepare(tape,replay,e){
    const {hdr,depth,settings,calls}=tape,d=textures.get(hdr);
    const {width,height}=hdr,stride=width*4,plane=stride*height;
    if(stride%256)throw Error('invalid dimensions');
    const read=d.createBuffer({size:plane*2,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    try{
      inside=true;
      if(replay){
        const p=e.beginRenderPass(settings);
        for(const [key,args] of calls)p[key](...args);
        p.end();
      }
      e.copyTextureToBuffer({texture:hdr},{buffer:read,bytesPerRow:stride},[width,height]);
      e.copyTextureToBuffer({texture:depth},{buffer:read,offset:plane,bytesPerRow:stride},[width,height]);

    }finally{inside=false;}
    return async()=>{
      try{
        await read.mapAsync(GPUMapMode.READ);
        const pixels=new Uint32Array(read.getMappedRange()).slice();
        const [color,z]=await Promise.all([sha(pixels.subarray(0,plane/4)),sha(pixels.subarray(plane/4))]);
        return {hdr:color,distance:z,pixels};
      }finally{read.destroy();}
    };
  }
  function enqueue(tape,replay){
    const d=textures.get(tape.hdr),e=d.createCommandEncoder();
    const collect=prepare(tape,replay,e);
    submit.call(d.queue,[e.finish()]);
    return collect();
  }
  const end=pp.end;
  pp.end=function(){
    const result=end.call(this);
    const tape=captures.get(this);
    if(tape&&armed){
      armed=false;
      challenge=tape;
      if(mode==='encoder'){
        tape.collectors=[prepare(tape,false,tape.encoder)];
        for(let n=0;n<iterations;n++)tape.collectors.push(prepare(tape,true,tape.encoder));
      }
    }
    return result;
  };
  qp.submit=function(batch){
    const list=Array.from(batch);
    const out=submit.call(this,list);
    if(enabled&&!inside){
      const tapes=list.map(x=>commands.get(x)).filter(Boolean);
      if(tapes.length>1)throw Error('Main pass aliasing');
      if(tapes.length===1){
        const tape=tapes[0];
        const challengeRow=tape===challenge;
        const row={trace:describe(tape),copies:[],challenge:challengeRow};
        if(tape.collectors){
          const [first,...rest]=tape.collectors;
          row.copy=first();row.copies=rest.map(collect=>collect());
        }else{
          row.copy=enqueue(tape,false);
          if(challengeRow&&mode==='batch'){
            for(let n=0;n<iterations;n++)row.copies.push(enqueue(tape,true));
          }
        }
        events.push(row);
        last=tape;
      }
    }
    return out;
  };
  globalThis.replayScene=async()=>{
    if(!last)throw Error('No original main pass');
    enabled=false;
    const index=events.findIndex(e=>e.challenge);
    if(index<0)throw Error('Missing challenge');
    const copies=await Promise.all(events[index].copies);
    if(mode==='serial'){
      if(last!==challenge)throw Error('application inputs no longer frozen');
      for(let i=0;i<iterations;i++)copies.push(await enqueue(last,true));
    }
    const original=[];
    for(const {trace,copy} of events)original.push({trace,...await copy});
    const after=await enqueue(challenge,true);
    const compare=(a,b)=>{
      const n=a.pixels.length/2;
      const count={rgb:0,z:0,both:0,sky:0,mixed:0,interior:0};
      const plane=a.pixels,ref=b.pixels;
      for(let i=0;i<n;i++){
        const x=plane[i]!==ref[i],y=plane[i+n]!==ref[i+n];
        if(!x&&!y)continue;
        count.rgb+=+x;count.z+=+y;count.both+=+(x&&y);
        const depth=Math.max(plane[i+n]&65535,ref[i+n]&65535);
        // Half-float words for 62016 (uncovered sky) and 150 (AO cutoff).
        if(depth>=0x7b92)count.sky++;
        else if(depth>=0x58b0)count.mixed++;
        else count.interior++;
      }
      return count;
    };
    for(const frame of [...copies,original[index]])frame.toAfter=compare(frame,after);
    for(const frame of [...copies,...original,after])delete frame.pixels;
    return {original,copies,index,trace:describe(challenge),after,contract:globalThis.contractCount??0};
  };
}
