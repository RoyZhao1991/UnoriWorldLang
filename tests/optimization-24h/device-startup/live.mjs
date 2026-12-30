// Only the DOM and GPU are stand-ins. Compile the actual tree and execute
// every emitted script plus the real Wasm. Do not splice runtime source.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {compile} from '../../../src/compile.mjs';
import {webPage} from '../../../src/web.mjs';
import {pseudo,summarise} from '../first-visible/lab/pseudo.mjs';

const turn=()=>new Promise(setImmediate);
const hash=x=>createHash('sha256').update(x).digest('hex');
function element(id){
  const attrs={};
  return {id,localName:id,attrs,style:{},children:[],addEventListener(){},
    append(...nodes){this.children.push(...nodes);},appendChild(n){this.append(n);return n;},
    remove(){},getAttribute:key=>attrs[key],setAttribute(key,v){attrs[key]=v;},
    get childElementCount(){return this.children.length;}};
}
const faults={
  userShader:/WGSL: fixture source/,pipeline:/fixture pipeline/,configure:/configure canvas/,
  nextConfigure:/configure canvas/,nextModule:/module creation/,nextPipeline:/second pipeline/,
  nextAdapter:/second adapter/,twice:/lost again/,queueError:/queue failure/,mapError:/image decode/,
  mapAfterLoss:/image decode/,alreadyLost:/lost before delivery/
};
const successes=['normal','late','reject','earlyReject','pending','maps','queue','queueReject'];
const replay=['queue','queueReject'];
const afterLoss=[...successes.slice(1),'nextConfigure','nextModule','nextPipeline','nextAdapter','twice'];

async function observe(html,release,manual,name){
  const boot=Promise.withResolvers(),held=Promise.withResolvers(),image=Promise.withResolvers();
  const el=Object.fromEntries(['boot','stage','gpu','hud','trap','trapmsg','restart'].map(id=>[id,element(id)]));
  const world={},history=[],devices=[];
  let attempts=0,animation=0,time=0,completedAt,view=0,init=0,memory;
  const count=event=>history.filter(k=>k===event).length;
  el.boot.remove=()=>{history.push('dismiss');boot.resolve();};
  Object.defineProperty(el.boot,'className',{set(v){if(v==='err'){history.push('error');boot.reject(Error(el.boot.textContent));}}});
  const document={getElementById:id=>el[id],createElementNS:(_,tag)=>element(tag),
    documentElement:element('html'),body:element('body'),addEventListener(){}};
  const wasm=Object.assign(Object.create(WebAssembly),{async instantiate(mod){
    const instance=await WebAssembly.instantiate(mod),X=instance.exports;
    memory=X.memory;
    return {exports:{...X,init(...args){init++;return X.init(...args);},view(...args){view++;return X.view(...args);}}};
  }});
  function create(index){
    const sim=pseudo(),dev=sim.device;
    devices.push(sim);
    Object.assign(dev.limits,{maxBindingsPerBindGroup:1000,maxStorageBuffersPerShaderStage:8});
    const retire=dev.destroy;
    dev.destroy=()=>{sim.retired=true;retire();};
    const lose=()=>sim.lost.resolve({reason:'unknown',message:index?'lost again':'initial loss'});
    if(name==='alreadyLost')sim.lost.resolve({reason:'unknown',message:'lost before delivery'});
    if(name===(index?'nextConfigure':'configure'))sim.context.configure=()=>{throw Error('configure canvas');};
    const shader=dev.createShaderModule;
    if(index&&name==='nextModule')dev.createShaderModule=()=>{throw Error('module creation');};
    if(name==='userShader')dev.createShaderModule=d=>({...shader(d),
      getCompilationInfo:async()=>({messages:[{type:'error',lineNum:1,message:'fixture source'}]})});
    // Include the synchronous per-format mipmap request in the same trace.
    dev.createRenderPipeline=d=>{
      const key=hash(JSON.stringify(d)).slice(0,32);
      const row={key,vertex:d.vertex.entryPoint,fragment:d.fragment?.entryPoint};
      sim.calls.push(row);return {...row,getBindGroupLayout:k=>({key,k})};
    };
    const pipeline=dev.createRenderPipelineAsync;
    let seen=false;
    dev.createRenderPipelineAsync=async descriptor=>{
      const value=await pipeline(descriptor);
      if(seen)return value;
      seen=true;
      if(index){
        if(name==='nextPipeline')throw Error('second pipeline');
        if(name==='twice'){lose();await held.promise;}
      }else if(name==='pipeline'||name==='userShader')throw Error('fixture pipeline');
      else if(['maps','mapError','mapAfterLoss'].includes(name)){
        // Make the loss happen after renderer setup, while waiting on images.
        setImmediate(()=>{
          if(name!=='mapError')lose();
          setImmediate(()=>name==='maps'?image.resolve(new ArrayBuffer(4)):image.reject(Error('image decode')));
        });
      }else if(afterLoss.includes(name)&&!replay.includes(name)){
        lose();
        if(name==='earlyReject'){await turn();throw Error('stale pipeline');}
        await held.promise;
      }
      return value;
    };
    dev.queue.onSubmittedWorkDone=async()=>{
      if(!index&&replay.includes(name)){lose();await held.promise;return;}
      if(name==='queueError')throw Error('queue failure');
      await turn();
      assert(!world.wl.ready&&!count('dismiss')&&!animation);
      const t=world.wl.diagnostics().timingsMs;
      assert(t.firstSubmit!==undefined&&t.firstComplete===undefined&&t.ready===undefined);
      // Synthetic clock units, to detect a timestamp that excluded this wait.
      time+=97;completedAt=time;history.push('complete');
    };
    return sim;
  }
  const root=create(0),request=root.gpu.requestAdapter;
  root.gpu.requestAdapter=(...args)=>{
    const index=attempts++;
    if(!index)return request(...args);
    if(index>1)throw Error('unexpected third device');
    if(name==='nextAdapter')throw Error('second adapter');
    return create(index).gpu.requestAdapter(...args);
  };
  el.gpu.getContext=()=>devices.at(-1).context;
  const context=vm.createContext({...root.globals,document,window:world,WebAssembly:wasm,Promise,
    performance:{now:()=>++time},location:{search:'?diagnostics=1'+(manual?'&manual=1&size=1920x1080&quality=native':'')},
    navigator:{gpu:root.gpu,language:'zh-CN',userAgent:manual?'AppleWebKit/605.1':'AppleWebKit/537.36 Chrome/159'},
    innerWidth:1920,innerHeight:1080,devicePixelRatio:1,isSecureContext:true,addEventListener(){},
    requestAnimationFrame(){animation++;return 1;},cancelAnimationFrame(){},
    OffscreenCanvas:class{getContext(){return {};}},
    console:{...console,error(){},warn(){}},fetch(){throw Error('offline fixture');},
    URLSearchParams,atob,btoa,Blob,Response,DecompressionStream,TextDecoder,TextEncoder,ArrayBuffer,
    AbortController,structuredClone,crypto,setTimeout,clearTimeout});
  if(['maps','mapError','mapAfterLoss'].includes(name))context.embeddedImages=[image.promise];
  let main;
  for(const [,attrs,body] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)){
    const id=attrs.match(/id="([^"]+)"/)?.[1];
    if(id)el[id]=Object.assign(element(id),{textContent:body});
    else if(attrs.includes('type="module"'))main=new vm.SourceTextModule(body,{context});
    else vm.runInContext(body,context);
  }
  await main.link(()=>{throw Error('unexpected import');});await main.evaluate();
  let timer;
  try{
    const timeout=new Promise((_,fail)=>{timer=setTimeout(()=>fail(Error('did not settle startup')),5000);});
    const settled=Promise.race([boot.promise,timeout]);
    if(faults[name])await assert.rejects(settled,faults[name]);else await settled;
  }finally{clearTimeout(timer);}
  if(['reject','queueReject'].includes(name))held.reject(Error('late completion after loss'));
  else if(name!=='pending')held.resolve();
  await turn();await turn();
  const wl=world.wl,d=wl.diagnostics(),times=d.timingsMs;
  const submitted=devices.map(x=>x.frames.length);
  assert.equal(attempts,afterLoss.includes(name)?2:1);
  if(faults[name]){
    assert(!wl.ready&&d.failures.length>0);
    assert.equal(times.ready,undefined);assert.equal(times.firstComplete,undefined);
    assert.equal(animation,0);assert.equal(count('dismiss'),0);assert.equal(count('error'),1);
    assert.equal(submitted.reduce((a,b)=>a+b),name==='queueError'?1:0);
    if(name==='alreadyLost'){
      assert.equal(d.failures.at(-1).code,'E_GPU_LOST');
      assert.equal(d.failures.at(-1).details.stage,'requestDevice');
      assert.equal(d.devices.length,0);
    }else assert(devices.every(x=>x.retired));
    return;
  }
  const device=devices.at(-1),replaced=attempts-1;
  assert(wl.ready&&!wl.trap&&d.programs&&!d.programs.closed);
  assert.equal(init,1);assert.equal(view,1);
  assert.equal(animation,manual?0:1);
  assert.deepEqual(history,['complete','dismiss']);
  assert.deepEqual(submitted,replaced?[replay.includes(name)?1:0,1]:[1]);
  assert.equal(d.devices.at(-1).capabilities.phase,replaced?'recovery':'startup');
  assert.equal(d.losses.length,replaced);assert.equal(devices.filter(x=>x.retired).length,replaced);
  assert(!device.retired);
  assert(times.firstSubmit<times.firstComplete&&times.firstComplete>=completedAt&&times.ready>=times.firstComplete);
  if(replaced)assert(times.firstSubmit>d.losses[0].time);
  if(!release){
    assert(wl.renderer.alive&&wl.renderer.device===device.device);
    assert.equal(wl.lost,replaced);assert.equal(wl.recovered,replaced);
    assert(wl.navigationMs>=times.firstComplete&&wl.firstFrameMs>=97);
  }
  assert.equal(el.hud.children.at(-1)?.textContent,'设备恢复检查');
  return {frame:summarise(device),memory:hash(new Uint8Array(memory.buffer)),overlay:hash(JSON.stringify(el.hud))};
}

for(const release of [false,true]){
  const fixture=compile(fileURLToPath(new URL('./surface.wl',import.meta.url)),{portable:true,release});
  const page=webPage({...fixture,streaming:null});
  for(const manual of [true,false]){
    const ref=await observe(page,release,manual,'normal');
    for(const name of [...successes.slice(1),...Object.keys(faults)]){
      try{
        const recovered=await observe(page,release,manual,name);
        if(!faults[name])assert.deepEqual(recovered,ref);
      }catch(e){throw Error(JSON.stringify({release,manual,name}),{cause:e});}
    }
  }
}
