// CPU-only test of the emitted offline module. Use --experimental-vm-modules.
// DOM and pointer capture are deterministic stand-ins, never a browser result.
import vm from 'node:vm';
import assert from 'node:assert/strict';
class Hub{
  listeners=new Map();
  addEventListener(type,fn,{signal}={}){
    if(!this.listeners.has(type))this.listeners.set(type,new Set());
    this.listeners.get(type).add(fn);
    signal?.addEventListener('abort',()=>this.listeners.get(type).delete(fn),{once:true});
  }
  removeEventListener(type,fn){this.listeners.get(type)?.delete(fn);}
  emit(type,event={}){
    const e={type,target:this,preventDefault(){this.defaultPrevented=true;},...event};
    for(const fn of this.listeners.get(type)??[])fn(e);
    return e;
  }
}
class El extends Hub{
  constructor(tag){super();this.localName=tag;}
  children=[];attributes=new Map();dataset={};style={setProperty(k,v){this[k]=v;}};
  classList={add(){},remove(){},toggle(){},contains(){return false;}};
  appendChild(x){this.children.push(x);x.parentNode=this;return x;}
  append(...nodes){nodes.forEach(n=>this.appendChild(n));}
  replaceChildren(...nodes){this.children=[];this.append(...nodes);}
  remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(n=>n!==this);}
  replaceWith(n){const p=this.parentNode;p.children[p.children.indexOf(this)]=n;n.parentNode=p;}
  contains(n){return n===this||this.children.includes(n);}
  get childElementCount(){return this.children.length;}
  get firstElementChild(){return this.children.at(0);}
  get lastElementChild(){return this.children.at(-1);}
  setAttribute(k,v){this.attributes.set(k,String(v));}
  removeAttribute(k){this.attributes.delete(k);}
  getAttribute(k){return this.attributes.get(k);}
  box={left:0,top:0,width:800,height:400};
  getBoundingClientRect(){return this.box;}
  querySelectorAll(){return [];}
  querySelector(tag){for(const n of this.children){if(n.localName===tag)return n;const m=n.querySelector(tag);if(m)return m;}return null;}
  matches(){return false;}
  closest(){return null;}
  get clientWidth(){return this.box.width;}
  get clientHeight(){return this.box.height;}
  held=new Set();
  setPointerCapture(id){if(this.deny)throw Error('Cannot acquire');if(!this.ignore)this.held.add(id);}
  hasPointerCapture(id){return this.held.has(id);}
  releasePointerCapture(id){this.held.delete(id);}
}
export async function offline(html,{manual=true,stubWorld,hidden=false}={}){
  if(!stubWorld)assert.doesNotMatch(html,/\bopenDevice\(/,'CPU harness accepts vector-only pages');
  const body=html.match(/<script type="module">([\s\S]+?)<\/script>/)[1];
  const ids=Object.fromEntries(['gpu','hud','boot','stage','trap','trapmsg','program','restart'].map(id=>[id,new El(id)]));
  ids.program.textContent=html.match(/id="program">([^<]*)<\/script>/)[1];
  const canvas=ids.gpu,doc=Object.assign(new Hub(),{
    getElementById:id=>ids[id],createElementNS:(_,tag)=>doc.createElement(tag),createElement:tag=>Object.assign(new El(tag),{ownerDocument:doc}),
    documentElement:new El('html'),body:new El('body'),hidden
  });
  const raf=new Map();
  let token=0,now=0;
  const win=new Hub(),errors=[];
  doc.defaultView=win;
  const g=vm.createContext(Object.assign(win,{
    console:{...console,error:e=>errors.push(e),warn(){}},document:doc,window:win,addEventListener:win.addEventListener.bind(win),
    performance:{now:()=>now},location:{search:manual?'?manual':''},navigator:{language:'zh-CN'},
    innerWidth:800,innerHeight:400,devicePixelRatio:1,URLSearchParams,Blob,Response,DecompressionStream,TextDecoder,TextEncoder,
    setTimeout,clearTimeout,AbortController,atob,btoa,structuredClone,WebAssembly,Uint8Array,Int32Array,Float32Array,ArrayBuffer,
    requestAnimationFrame(fn){raf.set(++token,fn);return token;},cancelAnimationFrame(id){raf.delete(id);},
    ResizeObserver:class{observe(){}disconnect(){}}
  }));
  // Optional CPU world test. Do not execute any classic scripts (prewarm,
  // GPU device or transport). Bind an inert renderer before the module runs.
  let prefix='';
  if(stubWorld){
    g.programBytes=Promise.resolve(stubWorld.wasm);
    g.rendererStub=async (_canvas,_prog,_files,lost)=>{
      win.simulateLoss=lost;
      return {alive:true,device:{queue:{async onSubmittedWorkDone(){}}},
        gpuTimes:[],redraw(){},destroy(){},frame(){return true;}};
    };
    prefix='createRenderer=rendererStub;\n';
  }
  const module=new vm.SourceTextModule(prefix+body,{context:g});
  await module.link(specifier=>{throw Error('Unexpected external module '+specifier);});
  await module.evaluate();
  for(let i=0;i<2000&&!win.wl.ready&&!errors.length;i++)await new Promise(r=>setTimeout(r,2));
  if(errors.length)throw errors[0];
  assert.equal(win.wl.ready,true,'wasm startup');
  const send=(type,pointerId,x=0,y=0,extra={})=>{
    if(type==='lostpointercapture')canvas.held.delete(pointerId);
    const dst=type==='pointerdown'||type==='lostpointercapture'||type==='wheel'?canvas:win;
    return dst.emit(type,{pointerType:'touch',pointerId,isPrimary:true,clientX:400+200*x,clientY:200-200*y,target:canvas,button:0,...extra});
  };
  return {win,doc,canvas,send,ids,errors,wl:win.wl,scheduled:()=>raf.size,
    elapse(ms){now+=ms;},
    advance:async(ms=17)=>{
      now+=ms;
      for(const [id,fn] of [...raf])if(raf.delete(id))await fn(now);
    }};
}
