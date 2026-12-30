import vm from 'node:vm';
import assert from 'node:assert/strict';

// Draw records only. A hardware test must independently check the actual texture.
export async function record(html,{release=false,pages}={}){
  const marks=[],archive=[],ready=Promise.withResolvers();
  let frame=0;
  const texture=d=>({width:d.size[0],height:d.size[1],depthOrArrayLayers:d.size[2]??1,
    sampleCount:d.sampleCount??1,mipLevelCount:d.mipLevelCount??1,format:d.format,
    createView(){return {texture:this};},destroy(){}});
  const dev={features:new Set(),limits:{maxTextureDimension2D:8192,maxBufferSize:2**28,maxTextureArrayLayers:256},
    queue:{writeBuffer(){},writeTexture(){},submit(){archive.push({frame:frame++,marks:marks.splice(0)});},
      onSubmittedWorkDone:async()=>{}},
    pushErrorScope(){},popErrorScope:async()=>null,lost:new Promise(()=>{}),addEventListener(){},removeEventListener(){},destroy(){},
    createShaderModule:d=>({code:d.code,getCompilationInfo:async()=>({messages:[]})}),
    createRenderPipelineAsync:async d=>d,createBindGroupLayout:d=>d,createPipelineLayout:d=>d,createBindGroup:d=>d,
    createSampler:d=>d,createTexture:texture,
    createBuffer:d=>({...d,getMappedRange:()=>new ArrayBuffer(d.size),unmap(){},destroy(){}}),
    createCommandEncoder(){return {beginRenderPass(d){
      const calls=[],pass={targets:(d.colorAttachments??[]).map(a=>a.resolveTarget?.texture.format??null),calls};
      marks.push(pass);
      return {setBindGroup(){},setVertexBuffer(){},setIndexBuffer(){},setScissorRect(...r){pass.rect=r;},
        setPipeline(p){calls.push(p.fragment?.entryPoint??p.vertex.entryPoint);},
        drawIndexed(){},draw(){},end(){}};
    },finish:()=>({})};}};
  const document={hidden:false,getElementById:id=>elements[id],createElementNS:()=>node(),addEventListener(){}};
  function node(){return {children:[],style:{},append(){},appendChild(n){this.children.push(n);return n;},remove(){},setAttribute(){},getAttribute(){return null;},addEventListener(){}};
  }
  const elements={};
  for(const id of ['hud','stage','trap','trapmsg','restart','boot','gpu','program'])elements[id]=node();
  elements.boot.remove=()=>ready.resolve();
  elements.program.textContent=html.match(/id="program">([^<]*)</)[1];
  const surface={configure(){},getCurrentTexture:()=>texture({format:'bgra8unorm',size:[640,360]})};
  function canvas(c){
    c.replaceWith=next=>{elements.gpu=next;};
    c.cloneNode=()=>canvas(node());
    c.getContext=()=>({...surface,unconfigure(){}});
    return c;
  }
  canvas(elements.gpu);
  const adapter={features:new Set(),info:{},limits:{},requestDevice:async()=>dev};
  let next,now=0;
  const context=vm.createContext({document,console:{log(){},warn(){},error:e=>ready.reject(e)},
    navigator:{language:'en',gpu:{getPreferredCanvasFormat:()=> 'bgra8unorm',requestAdapter:async()=>adapter}},
    location:{search:release?'?size=640x360&quality=native':'?manual=1&size=640x360&quality=native'},
    performance:{now:()=>now},structuredClone,WebAssembly,crypto,fetch:async(url)=>{assert.ok(pages?.has(url));return new Response(pages.get(url));},AbortController,URLSearchParams,Response,Blob,
    ArrayBuffer,Uint8Array,Uint32Array,Int32Array,Float32Array,TextDecoder,DecompressionStream,atob,
    GPUTextureUsage:{TEXTURE_BINDING:4,COPY_DST:2,COPY_SRC:1,STORAGE_BINDING:8,RENDER_ATTACHMENT:16},
    GPUBufferUsage:{MAP_READ:1,COPY_DST:8,COPY_SRC:4,UNIFORM:64,STORAGE:128,VERTEX:32,INDEX:16,QUERY_RESOLVE:512},
    GPUShaderStage:{VERTEX:1,FRAGMENT:2,COMPUTE:4},GPUMapMode:{READ:1},
    innerWidth:640,innerHeight:360,devicePixelRatio:1,addEventListener(){},
    requestAnimationFrame(fn){next=fn;return 1;},cancelAnimationFrame(){next=null;}});
  context.window=context;
  for(const [,attr,src] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)){
    if(attr.includes('octet-stream'))continue;
    if(attr.includes('type="module"')){
      const mod=new vm.SourceTextModule(src,{context});await mod.link(()=>assert.fail('missing bundle'));await mod.evaluate();
    }else vm.runInContext(src,context);
  }
  await ready.promise;
  const {wl}=context;
  async function visit(input){
    now+=20;
    if(input)wl.io.write(input);
    const index=archive.length;
    if(release)await next(now);
    else{wl.renderer.redraw();wl.step(1);wl.frame(0);}
    return archive.slice(index);
  }
  return {archive,visit,context};
}
