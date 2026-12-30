// Execute the emitted page and Wasm without rewriting the runtime. Only
// WebGPU, animation scheduling and the small DOM used by these fixtures are fake.
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {compile} from '../../../src/compile.mjs';
import {webPage} from '../../../src/web.mjs';
import {pseudo as raster} from '../first-visible/lab/pseudo.mjs';
export function pseudo(){
  const sim=raster();
  sim.device.createComputePipelineAsync=async desc=>{
    const compute=desc.compute.entryPoint;
    sim.calls.push({compute});
    return {compute,getBindGroupLayout:k=>({compute,k})};
  };
  const encoder=sim.device.createCommandEncoder;
  sim.device.createCommandEncoder=()=>{
    const e=encoder(),finish=e.finish,dispatches=[];
    e.beginComputePass=()=>({
      setPipeline(){},setBindGroup(){},dispatchWorkgroups(...args){dispatches.push(args);},end(){}
    });
    e.finish=()=>finish().concat(dispatches.length?[{dispatches}]:[]);
    return e;
  };
  return sim;
}
export const turn=()=>new Promise(setImmediate);
export async function flush(){await turn();await turn();}
export function pageFor(name,release=false){
  const code=compile(fileURLToPath(new URL(name,import.meta.url)),{portable:true,release});
  return webPage({...code,streaming:null});
}
function element(id){
  let parent;
  const children=[],attrs={};
  return {id,localName:id,children,style:{},attrs,addEventListener(){},
    getAttribute:k=>attrs[k],setAttribute(k,v){attrs[k]=v;},
    link(node){parent=node;},append(...kids){for(const child of kids){children.push(child);child.link(this);}},
    appendChild(child){this.append(child);return child;},
    remove(){if(parent)parent.children.splice(parent.children.indexOf(this),1);},
    replaceWith(child){parent.children[parent.children.indexOf(this)]=child;child.link(parent);},
    get firstElementChild(){return children[0];},get lastElementChild(){return children.at(-1);},
    get childElementCount(){return children.length;}
  };
}
export async function run(html,{manual=true,trace=true,expose}={}){
  const sim=pseudo(),boot=Promise.withResolvers(),user={},events=[],instances=[];
  Object.assign(sim.device.limits,{maxBindingsPerBindGroup:1000,maxStorageBuffersPerShaderStage:8});
  const el=Object.fromEntries(['boot','stage','gpu','hud','restart','trap','trapmsg'].map(id=>[id,element(id)]));
  el.gpu.getContext=()=>sim.context;
  el.boot.remove=()=>boot.resolve();
  Object.defineProperty(el.boot,'className',{set(v){if(v==='err')boot.reject(Error(el.boot.textContent));}});
  const document={getElementById:id=>el[id],createElementNS:(_,id)=>element(id),documentElement:element('html'),body:element('body')};
  const api=Object.create(WebAssembly);
  api.instantiate=async mod=>{
    const instance=await WebAssembly.instantiate(mod);
    instances.push(instance);
    return {exports:{...instance.exports,view(...args){events.push('view');return instance.exports.view(...args);}}};
  };
  let time=0;
  // Use the same Promise realm for the immediate-loss race and GPUDevice.lost.
  const ctx=vm.createContext({...sim.globals,Promise,URLSearchParams,
    location:{search:'?'+(manual?'manual=1&size=1920x1080&quality=native&':'')+(trace?'diagnostics=1':'')},
    window:user,document,performance:{now:()=>++time},innerWidth:1920,innerHeight:1080,devicePixelRatio:1,
    navigator:{gpu:sim.gpu,language:'en',userAgent:'AppleWebKit/625.1 Safari/625.1'},isSecureContext:true,
    requestAnimationFrame:()=>1,cancelAnimationFrame(){},addEventListener(){},
    atob,btoa,Blob,Response,DecompressionStream,TextDecoder,TextEncoder,WebAssembly:api,ArrayBuffer,structuredClone,
    console:{...console,warn(){}},crypto,AbortController,setTimeout,clearTimeout,
    fetch(){throw Error('network disabled');}
  });
  ctx.globalThis=ctx;
  expose?.({ctx,el,user,sim,events,instances});
  let main;
  for(const [,attrs,body] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)){
    const id=attrs.match(/id="([^"]+)"/)?.[1];
    if(id)el[id]=Object.assign(element(id),{textContent:body});
    else if(attrs.includes('type="module"'))main=new vm.SourceTextModule(body,{context:ctx});
    else vm.runInContext(body,ctx);
  }
  assert(main);
  await main.link(()=>{throw Error('unresolved import');});await main.evaluate();
  let timer;
  try{
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('startup did not settle')),5000);});
    await Promise.race([boot.promise,timeout]);
  }finally{clearTimeout(timer);}
  assert(user.wl.ready&&!user.wl.trap);
  assert.equal(instances.length,1);
}
