import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const digest=x=>createHash('sha256').update(x).digest('hex').slice(0,32);
const hash=x=>digest(JSON.stringify(x));
const noop=()=>{};
export function pseudo(options={}){
 const calls=[],frames=[],uploads=[],modules=[];
 const usage=Object.fromEntries('UNIFORM STORAGE COPY_DST COPY_SRC VERTEX INDEX MAP_READ RENDER_ATTACHMENT TEXTURE_BINDING STORAGE_BINDING QUERY_RESOLVE'.split(' ').map((n,i)=>[n,1<<i]));
 const shaders={VERTEX:1,FRAGMENT:2,COMPUTE:4};
 const lost=Promise.withResolvers();
 let buf=0,tex=0,launched=0,disposed=false;
 function texture(d){const [width,height,depthOrArrayLayers=1]=d.size;
   const id=++tex;
   return {id,width,height,depthOrArrayLayers,format:d.format,mipLevelCount:d.mipLevelCount??1,sampleCount:d.sampleCount??1,destroy:noop,createView:p=>({id,info:d,view:p})};}
 const context={configure:noop,getCurrentTexture:()=>texture({format:'bgra8unorm',size:[1920,1080]})};
 const feature=new Set();
 const device={
   features:feature,limits:{maxBufferSize:2**28,maxStorageBufferBindingSize:2**27},lost:lost.promise,
   createShaderModule({code}){
     const m={module:hash(code),getCompilationInfo:async()=>({messages:[]})};
     modules.push(m.module);return m;
   },
   createRenderPipeline(){throw Error('Unexpected synchronous request');},
   async createRenderPipelineAsync(descriptor){
     const key=hash(descriptor);
     const x={key,vertex:descriptor.vertex.entryPoint,fragment:descriptor.fragment?.entryPoint};
     if(options.failAt===calls.length&&!options.failed){options.failed=true;throw Error('mock pipeline failure');}
     calls.push(x);
     if(options.waitPages)await options.waitPages.promise;
     if(options.delay&&frames.length)await options.delay.promise;
     if(calls.length===options.loseAfter){
       lost.resolve({reason:'unknown',message:'simulated loss'});
       await Promise.resolve();
     }
     return {key,vertex:x.vertex,fragment:x.fragment,getBindGroupLayout:k=>({key,k})};
   },
   createPipelineLayout:o=>o,createBindGroupLayout:o=>o,createBindGroup:d=>({group:hash(d)}),
   createTexture:texture,createSampler:d=>d,
   createBuffer({size,usage}){let range;return {id:++buf,size,usage,destroy:noop,getMappedRange(){return range??=new ArrayBuffer(size);},unmap:noop};},
   destroy(){disposed=true;lost.resolve({reason:'destroyed'});},
   createCommandEncoder(){
     const out=[];
     return {
      beginRenderPass(d){
       const ops=[];
       out.push({pass:hash(d),ops});
       const f=n=>(...args)=>ops.push([n,...args]);
       return {setPipeline(p){assert.ok(p?.key);ops.push(['pipeline',p.key,p.vertex,p.fragment]);},
         setBindGroup:f('group'),setIndexBuffer:f('index'),setVertexBuffer:f('vertex'),draw:f('draw'),drawIndexed:f('drawIndexed'),setScissorRect:f('clip'),end:f('end')};
      },
      copyBufferToBuffer:(...a)=>out.push(['copyBuffer',...a]),copyTextureToTexture:(...a)=>out.push(['copyTexture',...a]),
      finish:()=>out
     };
   },
   queue:{
     writeTexture:noop,
     writeBuffer(b,offset,source,start=0,size){
       const stride=source.BYTES_PER_ELEMENT??1;
       const bytes=new Uint8Array(source.buffer??source,(source.byteOffset??0)+start*stride,size===undefined?source.byteLength-start*stride:size*stride);
       uploads.push([b.id,offset,bytes.length,digest(bytes)]);
     },
     submit(ops){assert.ok(!disposed);launched++;frames.push({ops,pipelines:calls.length,uploads:uploads.splice(0)});},
     async onSubmittedWorkDone(){}
   }
 };
 const gpu={getPreferredCanvasFormat:()=> 'bgra8unorm',async requestAdapter(){return {
   info:{vendor:'cpu-fake',architecture:'simulation',isFallbackAdapter:false},features:feature,limits:device.limits,
   async requestDevice(){return device;}
 };}};
 return {gpu,context,calls,frames,device,modules,lost,globals:{GPUShaderStage:shaders,GPUTextureUsage:usage,GPUBufferUsage:usage,GPUColorWrite:{ALL:15}}};
}
export function summarise(sim){
 return {requests:sim.calls.length,modules:sim.modules.length,pipelineSet:hash(sim.calls.map(c=>c.key).sort()),
   submissions:sim.frames.map(f=>({requested:f.pipelines,encoded:hash(f.ops),uploads:hash(f.uploads),draws:f.ops.flat(2).flatMap(o=>o.ops??[]).filter(o=>o[0]==='drawIndexed').length}))};
}
