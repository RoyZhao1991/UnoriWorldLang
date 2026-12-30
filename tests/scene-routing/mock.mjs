import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
export function canvas(){
  let configured=false;
  const ctx={configure(){assert.equal(configured,false);configured=true;},unconfigure(){configured=false;},
    getCurrentTexture(){assert.ok(configured);return {createView:()=>({})};}};
  return {width:128,height:72,getContext:()=>ctx,get mounted(){return configured;}};
}
export function device(audit=false){
  const trace=[],writes=[],allocs=[];
  const hash=data=>createHash('sha256').update(data).digest('hex');
  const attachment=v=>v?.source?[v.source.format,v.source.width,v.source.height,v.source.sampleCount]:null;
  const record=(...args)=>{if(audit)trace.push(args);};
  const lost=Promise.withResolvers(),allocations=[],uploaded=[],scopes=[],fences=[],groups=[];
  const counts={submits:0,destroy:0,draws:0,used:0};
  const d=new EventTarget();
  const allocation=(kind,desc)=>{
    const x={kind,...desc,id:allocations.length,alive:true,
      destroy(){assert.equal(x.alive,true);x.alive=false;}};
    if(audit)allocs.push(JSON.stringify([kind,desc]));
    allocations.push(x);return x;
  };
  const pass={setPipeline(){},setBindGroup(_slot,group){
    if(audit)record('bindings',_slot,group.entries.map(e=>[e.binding,attachment(e.resource)??e.resource?.buffer?.size]));
    for(const {resource} of group.entries)if(resource?.source){assert.ok(resource.source.alive);counts.used++;}
  },setVertexBuffer(){},setIndexBuffer(){},setScissorRect(...x){record('scissor',...x);},drawIndexed(...x){record('indexed',...x);counts.draws++;},
    draw(...x){record('draw',...x);},end(){record('end');}};
  Object.assign(d,{
    lost:lost.promise,features:new Set(),limits:{maxTextureDimension2D:8192,maxTextureDimension3D:2048,maxTextureArrayLayers:256,maxBufferSize:1<<28,minStorageBufferOffsetAlignment:256},
    pushErrorScope(kind){scopes.push(kind);},popErrorScope(){
      const k=scopes.pop();
      if(k==='validation'&&d.gate){const p=d.gate;d.gate=null;return p;}
      return Promise.resolve(null);
    },queue:{
      writeBuffer(b,offset,data,start=0,size){
        assert.ok(b.alive&&offset<=b.size);
        if(audit){
          const bytes=ArrayBuffer.isView(data)?new Uint8Array(data.buffer,data.byteOffset,data.byteLength):new Uint8Array(data);
          const unit=data.BYTES_PER_ELEMENT??1;
          writes.push(JSON.stringify([b.size,b.usage,offset,hash(bytes.subarray(start*unit,size===undefined?undefined:(start+size)*unit))]));
        }
      },
      writeTexture({texture},bytes,layout,size){
        assert.ok(texture.alive);uploaded.push({texture,bytes:bytes instanceof ArrayBuffer?new Uint8Array(bytes.slice(0)):Uint8Array.from(bytes),layout,size});
      },
      submit(){counts.submits++;record('submit');},
      onSubmittedWorkDone(){const x=Promise.withResolvers();fences.push(x);return x.promise;}
    },
    createBuffer(desc){
      const x=allocation('buffer',desc);let bytes;
      return Object.assign(x,{getMappedRange(){assert.ok(x.alive);return bytes??=new ArrayBuffer(desc.size);},unmap(){if(audit&&x.mappedAtCreation)writes.push('initial '+hash(new Uint8Array(bytes)));},mapAsync:async()=>{}});
    },
    createTexture(desc){
      const x=allocation('texture',desc),[width,height,depthOrArrayLayers=1]=desc.size;
      return Object.assign(x,{width,height,depthOrArrayLayers,mipLevelCount:desc.mipLevelCount??1,sampleCount:desc.sampleCount??1,
        createView(){assert.ok(x.alive);return {source:x};}});
    },
    createShaderModule({code}){if(audit)record('module',hash(code));return {getCompilationInfo:async()=>({messages:code==='error'?[{type:'error',message:'bad fixture',lineNum:1}]:[]})};},
    createRenderPipelineAsync:async()=>{
      if(d.pipelineGate)await d.pipelineGate;
      return {getBindGroupLayout(){return {};}};
    },
    createComputePipelineAsync:async()=>({getBindGroupLayout:()=>({})}),
    createQuerySet:desc=>allocation('query',desc),
    createBindGroupLayout:x=>x,createPipelineLayout:x=>x,createSampler:x=>x,
    createBindGroup(g){groups.push(g);return g;},
    createCommandEncoder(){return {beginComputePass(){return {...pass,dispatchWorkgroups(...n){record('compute',...n);}};},beginRenderPass(d){
      if(audit)record('begin',d.colorAttachments.map(x=>[attachment(x.view),attachment(x.resolveTarget),x.loadOp,x.storeOp,x.clearValue]),
        attachment(d.depthStencilAttachment?.view));
      return pass;
    },copyTextureToBuffer(){},copyBufferToBuffer(){},resolveQuerySet(q){assert.ok(q.alive);},finish:()=>({})};},
    destroy(){
      counts.destroy++;
      lost.resolve({reason:'destroyed',message:'owner retired'});
      for(const x of fences.splice(0))x.resolve();
    }
  });
  return {dev:d,adapter:{info:{}},capabilities:{},counts,trace,writes,allocs,allocations,uploaded,fences,groups,
    async flush(owner){for(const f of fences.splice(0))f.resolve();await owner.settled();}};
}
