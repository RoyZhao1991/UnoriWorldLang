// Run the actual single-file loader in an isolated JS realm with a recording
// CPU device. No prototype modification or browser needed.
import vm from 'node:vm';
import {device,canvas} from './mock.mjs';
import assert from 'node:assert/strict';
export async function player(html,{manual=true,packed=false,onDevice,hidden=false,diagnostics=false,clock,userAgent=''}={}){
  const opened=[],messages=[],nodes={},events=new Map(),ready=Promise.withResolvers();
  function addEventListener(name,fn){if(!events.has(name))events.set(name,[]);events.get(name).push(fn);}
  const dispatch=(name,event={})=>events.get(name)?.forEach(fn=>fn({type:name,...event}));
  function surface(){
    const el=canvas(),listeners=new Map(),captured=new Set();
    return Object.assign(el,{cloneNode:surface,
      setPointerCapture:id=>captured.add(id),hasPointerCapture:id=>captured.has(id),releasePointerCapture:id=>captured.delete(id),
      getBoundingClientRect:()=>({width:el.width,height:el.height,left:0,top:0}),
      addEventListener(name,f){listeners.set(name,f);},
      send(name,e){listeners.get(name)?.(e);},
      replaceWith(next){
      assert.strictEqual(nodes.gpu,el);nodes.gpu=next;
    }});
  }
  function node(){
    return {style:{},children:[],appendChild(el){this.children.push(el);return el;},
      append(el){this.children.push(el);},remove(){},setAttribute(){},getAttribute(){return null;}};
  }
  Object.assign(nodes,{gpu:surface(),hud:node(),trap:node(),trapmsg:node(),restart:node(),stage:node(),
    program:{...node(),textContent:html.match(/id="program">([^<]*)</)[1]},
    boot:{remove(){ready.resolve();},set className(value){if(value==='err')ready.reject(messages.at(-1)[1]);}}});
  const document={hidden,getElementById:name=>nodes[name],createElementNS:node,addEventListener};
  const features=new Set(packed?['rg11b10ufloat-renderable','timestamp-query']:[]);
  const adapter={features,limits:{},info:{},async requestDevice(){
    const d=device(true);opened.push(d);
    d.dev.features=new Set(features);
    d.dev.queue.onSubmittedWorkDone=()=>Promise.resolve();
    if(onDevice)await onDevice(d,opened.length-1);
    return d.dev;
  }};
  const console={};for(const k of ['error','warn','log'])console[k]=(...xs)=>messages.push([k,...xs]);
  let next;
  const context=vm.createContext({console,performance:clock??performance,structuredClone,ArrayBuffer,Uint8Array,Int32Array,Uint32Array,Float32Array,
    TextDecoder,URLSearchParams,WebAssembly,AbortController,Response,Blob,DecompressionStream,atob,
    navigator:{language:'en',userAgent,gpu:{getPreferredCanvasFormat:()=> 'bgra8unorm',requestAdapter:async()=>adapter}},
    GPUTextureUsage:{TEXTURE_BINDING:4,COPY_DST:2,COPY_SRC:1,STORAGE_BINDING:8,RENDER_ATTACHMENT:16},
    GPUShaderStage:{VERTEX:1,FRAGMENT:2,COMPUTE:4},GPUMapMode:{READ:1},
    GPUBufferUsage:{MAP_READ:1,COPY_DST:8,COPY_SRC:4,UNIFORM:64,STORAGE:128,VERTEX:32,INDEX:16,QUERY_RESOLVE:512},
    document,location:{search:manual?'?manual':''},innerWidth:128,innerHeight:72,devicePixelRatio:1,
    addEventListener,requestAnimationFrame(fn){next=fn;return 1;},cancelAnimationFrame(){next=null;}});
  if(diagnostics)context.location.search+=(manual?'&':'?')+'diagnostics=1';
  context.window=context;
  for(const [,opts,src] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)){
    if(opts.includes('octet-stream'))continue;
    if(opts.includes('type="module"')){
      const module=new vm.SourceTextModule(src,{context});await module.link(()=>assert.fail('unbundled import'));await module.evaluate();
    }else vm.runInContext(src,context);
  }
  await ready.promise;
  let now=performance.now();
  return {wl:context.wl,messages,opened,nodes,dispatch,document,scheduled:()=>!!next,step:()=>next?.(clock?clock.now():now=Math.max(now,performance.now())+40),context,
    key:code=>dispatch('keydown',{code,preventDefault(){}})};
}
