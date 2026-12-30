// Thin host: loads one compiled .wasm, feeds input and time, copies buffers out. All behaviour lives in the module.
import { createRenderer } from './render.js';
import { drainCommands, vectorLayer, WordSpan } from './vector.js';
import {ports} from './ports.js';
import { qualityControl } from './quality.js';
import {runtimeDiagnostics} from './diagnostics.js';
import {meshPlane,unplane} from './mesh.js';
const $ = id => document.getElementById(id), q = new URLSearchParams(location.search), hud = $('hud'), layer = vectorLayer(hud);
let canvas=$('gpu');
/*scenes:start*/let scenes;/*scenes:end*/
const t0 = performance.now(), dec = new TextDecoder(), manual = q.has('manual')/*inspecthdr:start*/||typeof sceneInspection!=='undefined'/*inspecthdr:end*/;
const diagnostics=q.get('diagnostics')==='1'?runtimeDiagnostics():null;
const dims = q.get('size')?.match(/^(\d{1,4})x(\d{1,4})$/)?.slice(1).map(Number);
const forced = dims?.every(n => n >= 4 && n <= 4096) && dims[0]*dims[1] <= 8294400 ? dims : null;
let world, bootFailed=false;
let quality, density, vectorOnly, needsSize, request, requestedViewport;
let prog, R, queue = [], acc = 0, last = 0, stopped = null, clock = 0, running = false;
let away=false,frozen=false,asleep=!!document.hidden,waiting;

function inline(node) {
  const bytes=Uint8Array.fromBase64 ? Uint8Array.fromBase64(node.textContent)
    : Uint8Array.from(atob(node.textContent), c => c.charCodeAt(0));
  node.remove();
  return bytes;
}
const unzip=bytes=>new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
async function assets() {
  if (typeof embedded !== 'undefined') {
    const bytes=await programBytes;programBytes=null;
    return [bytes,embedded[1]];
  }
  return Promise.all(['program.wasm', 'post.wgsl'].map(async f => { const r = await fetch(f, { cache: 'no-store' }); if (!r.ok) throw new Error(`${f}: ${await r.text()}`); return f.endsWith('wasm') ? r.arrayBuffer() : r.text(); }));
}
function progress(zh,en) {
  const status=$('boot');
  // A late GPU progress callback must not replace an earlier load error.
  if(status&&!bootFailed) status.textContent=navigator.language.startsWith('zh') ? zh : en;
}
async function matchesPage(bytes,url){
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')+'.wlp'===url;
}
// Only the finest level is optional. Coarser levels are always present,
// even on a failed HTTP request or while decompressing an offline page.
function detailCache(rows,p) {
  const {meta,sections}=p, L=meta.layout, width=meta.indexFormat==='uint16'?2:4;
  const loaded=new Set(), incoming=new Map(), fading=new Map();
  const v=new Uint32Array(sections.vertices), parents=new Uint32Array(sections.parents);
  const stats={total:rows.length,requested:0,ready:0,bytes:0,failed:0,
    get pending(){return incoming.size-loaded.size-stats.failed;}};
  const pages=new Map(rows.map(([id,split,length,url])=>[id,{id,split,length,url,slots:[]}]));
  if(meta.residency){
    stats.evicted=0;stats.revision=0;
    for(const owner of meta.residency)for(const id of owner.ids){
      const page=pages.get(id);if(page)page.owner=owner;
    }
  }
  const stride=meta.batches.length*meta.lodLevels;
  meta.batches.forEach(({mesh},i)=>{
    const page=pages.get(mesh);
    if(page) for(let j=i*meta.lodLevels;j<L.count.words;j+=stride)page.slots.push(j);
  });
  // Reserve the final geometry costs before requesting optional bytes.
  // Count a shared prefix once per mesh and an index range once per LOD,
  // including shadow and mirror views. Visible detail is always requested.
  const budget=meta.residency&&meta.universe?.geometryBytes;
  const refused=new Set(), cap=budget&&Math.floor(budget/48)*48;
  const indexCost=(m,l)=>48*Math.ceil(m.lods[l][1]*width/48);
  function reserve(){
    const first=L.count.addr>>2, use=new Map();
    let live=0;
    for(let j=0;j<L.count.words;j++){
      if(!p.i32[first+j])continue;
      const slot=j%stride,l=slot%meta.lodLevels,id=meta.batches[Math.floor(slot/meta.lodLevels)].mesh;
      const m=meta.meshes[id];
      if(!m.prefix)continue;
      let entry=use.get(id);
      if(!entry)use.set(id,entry={mask:0,bytes:0});
      if(entry.mask&(1<<l))continue;
      entry.mask|=1<<l;
      const bytes=Math.max(entry.bytes,m.prefix[l]);
      live+=indexCost(m,l)+bytes-entry.bytes;entry.bytes=bytes;
    }
    refused.clear();
    for(const group of meta.residency){
      if(!p.i32[group.want>>2])continue;
      let extra=0;
      for(const id of group.ids){
        const m=meta.meshes[id],entry=use.get(id);
        if(!m.prefix||(entry?.mask&1))continue;
        extra+=indexCost(m,0)+m.prefix[0]-(entry?.bytes??0);
      }
      if(live+extra<=cap)live+=extra;
      else for(const id of group.ids)if(!(use.get(id)?.mask&1))refused.add(id);
    }
  }
  async function read(page,request) {
    const {id,split,length,url}=page;
    stats.requested++;
    let bytes;
    if(url) {
      const rsp=await fetch(url,{signal:request.signal});
      if(!rsp.ok)throw Error('HTTP '+rsp.status);
      bytes=new Uint8Array(await rsp.arrayBuffer());
      if(!await matchesPage(bytes,url))throw Error('geometry hash mismatch');
    } else {
      // Retain the compressed offline source only for evictable pages.
      bytes=page.offline??inline($('detail-'+id));
      if(page.owner)page.offline=bytes;
    }
    if(request.signal.aborted)return;
    if(bytes.length!==length)throw Error('truncated geometry');
    const raw=new Uint8Array(await unzip(bytes)), [start,n]=meta.meshes[id].lods[0];
    if(request.signal.aborted)return;
    if(raw.length!==split+n*width)throw Error('invalid geometry length');
    const words=new Uint32Array(unplane(raw.subarray(0,split),40).buffer);
    if(page.owner)page.vertices=new Uint32Array(words.length/10);
    for(let j=0;j<words.length;j+=10){
      if(page.owner)page.vertices[j/10]=words[j];
      const k=words[j]; parents[k]=words[j+1];
      for(let h=0;h<8;h++)v[k*8+h]=words[j+2+h];
    }
    new Uint8Array(sections.indices).set(unplane(raw.subarray(split),width),start*width);
    if(meta.residency)stats.revision++;
    loaded.add(id);stats.ready++;stats.bytes+=length;
    // No parent geometry was presented before the first local frame.
    if(!manual && R && (page.url||wl.ready))fading.set(id,null);
  }
  function get(page) {
    if(!incoming.has(page.id)){
      const job=page.request=new AbortController();
      incoming.set(page.id,read(page,job).catch(e=>{
        if(job.signal.aborted)return;
        if(meta.residency)stats.revision++;
        stats.failed++;page.failed=true;console.warn('Keeping coarse geometry',page.id,e.message);
      }));
    }
    return incoming.get(page.id);
  }
  function release(page){
    const {id}=page;
    if(!incoming.delete(id))return;
    page.request.abort();
    fading.delete(id);stats.revision++;
    if(page.failed){stats.failed--;page.failed=false;}
    if(!loaded.delete(id))return;
    for(const k of page.vertices){parents[k]=0;v.fill(0,k*8,k*8+8);}
    const [start,n]=meta.meshes[id].lods[0];
    new Uint8Array(sections.indices).fill(0,start*width,(start+n)*width);
    page.vertices=null;stats.evicted++;stats.ready--;stats.bytes-=page.length;
  }
  return {stats,denied:id=>refused.has(id),failed:id=>pages.get(id)?.failed,available:id=>!pages.has(id)||loaded.has(id),
    all:()=>Promise.all([...pages.values()].map(get)),
    request(wait=false,firstLocal) {
      if(!meta.residency&&stats.ready+stats.failed===stats.total && !fading.size)return;
      if(budget)reserve();
      const pending=wait?[]:null, now=performance.now();
      let blend;
      for(const page of pages.values()){
        const needed=()=>page.slots.some(j=>p.i32[(L.count.addr>>2)+j]);
        const wanted=page.owner&&p.i32[page.owner.want>>2];
        if(page.owner&&(!wanted||refused.has(page.id))&&!needed()){release(page);continue;}
        if(!loaded.has(page.id)){
          if((wait || !incoming.has(page.id)) && (wanted||needed())){
            const job=get(page); if(wait)pending.push(job);
            if(firstLocal&&!page.url&&needed())firstLocal.push(job);
          }
          continue;
        }
        if(wait || !fading.has(page.id))continue;
        const start=fading.get(page.id);
        if(start===null)fading.set(page.id,now);
        const t=(now-(start??now))/160;
        if(t>=1){fading.delete(page.id);continue;}
        // Blend from the parent to the current projected shape. A static
        // camera reuses Wasm's result, so never write the fade back to it.
        const weight=1-t*t*(3-2*t);
        for(const j of page.slots) {
          const n=p.i32[(L.count.addr>>2)+j];
          if(!n)continue;
          const a=p.i32[(L.first.addr>>2)+j], base=L.morph.addr>>2;
          blend??=p.f32.slice(base,base+p.i32[L.n_visible.addr>>2]);
          for(let k=a;k<a+n;k++)blend[k]+=(1-blend[k])*weight;
        }
      }
      if(wait)return Promise.all(pending);
      if(blend)return new Int32Array(blend.buffer);
    }};
}
function unpackProgram(mod,post/*maskmotion:start*/,entry/*maskmotion:end*/){
  const sec=n=>WebAssembly.Module.customSections(mod,'world.'+n)[0];
  const meta = JSON.parse(dec.decode(sec('meta')));
  /*maskmotion:start*/if(typeof maskRows!=='undefined'&&maskRows[entry])maskBindings.set(meta,maskRows[entry]);
  /*maskmotion:end*/const cold=sec('cold');
  function mesh(name,stride) {
    const bytes = sec(name);
    if (!meta.deltaPlanes) return bytes;
    return meshPlane(bytes,stride,name==='vertices'||name==='parents'?cold:null,meta.vertices);
  }
  return { mod, meta, /*inspecthdr:start*/inspectRadiance:typeof sceneInspection!=='undefined',/*inspecthdr:end*/sections: { dfg:sec('dfg'), skin:meta.rigs && sec('skin'), wgsl: dec.decode(sec('wgsl')), light: meta.lightGrid && sec('light'), transfer:meta.transport && mesh('transfer',4), parents:mesh('parents',4), vertices: mesh('vertices',32), indices: mesh('indices',meta.indexFormat==='uint16'?2:4) }, files: { post } };
}
/*vectorfont:start*/let rootFace,activeFace;
async function prepareVectorFont(p){
  const spec=p.meta.vectorFont;
  if(!spec)return rootFace;
  if(spec.id===rootFace?.id)return rootFace;
  if(spec.id===activeFace?.id)return activeFace;
  const start=diagnostics?.clock();
  try{
    if(!document.fonts?.add||!document.fonts?.delete)throw Error('Font loading is unavailable');
    const [bytes]=WebAssembly.Module.customSections(p.mod,'world.font');
    if(!bytes||bytes.byteLength!==spec.bytes)throw Error('Missing vector font data');
    const face=new FontFace('wl-'+spec.id,bytes,{weight:'500'});
    // A candidate face remains detached from the document until commit.
    await face.load();
    return {id:spec.id,face};
  }catch(cause){
    throw Object.assign(Error('Cannot load vector font ('+spec.format+'): '+cause.message,{cause}),{code:'E_FONT'});
  }finally{diagnostics?.duration('lastVectorFont',start);}
}
function showVectorFont(next,surface){
  if(next===activeFace){
    if(surface)canvas.replaceWith(surface);
    return;
  }
  if(next){
    try{document.fonts.add(next.face);}
    catch(cause){throw Object.assign(Error('Cannot register vector font: '+cause.message,{cause}),{code:'E_FONT'});}
  }
  if(surface){
    try{canvas.replaceWith(surface);}
    catch(error){if(next)document.fonts.delete(next.face);throw error;}
  }
  if(activeFace)document.fonts.delete(activeFace.face);
  activeFace=next;
  hud.style.fontFamily=next?JSON.stringify(next.face.family)+',system-ui,sans-serif':'';
  hud.style.fontSynthesis=next?'none':'';
}
function clearVectorFont(){showVectorFont(undefined);rootFace=undefined;}
/*vectorfont:end*/async function load() {
  progress('正在读取场景','Reading scene');
  const [bin, post] = await assets();
  const fetched=diagnostics?.clock();
  if(diagnostics)diagnostics.stages.assetWait=fetched-t0;
  const mod=await WebAssembly.compile(bin);
  diagnostics?.duration('wasmCompile',fetched);
  prog=unpackProgram(mod,post/*maskmotion:start*/,0/*maskmotion:end*/);
  const meta=prog.meta;
  if(diagnostics){prog.diagnostics=diagnostics;diagnostics.programBytes(bin.byteLength);}
  if(typeof linkedBuild!=='undefined')prog.buildIdentity=linkedBuild;
  if(typeof detail!=='undefined' && detail.length) prog.sections.detail=detailCache(detail,prog);
/*scenes:start*/  if(meta.scenes){/*vectorfont:start*/
    const groupFont=meta.scenes.plan.vectorFont;/*vectorfont:end*/
    const open=/*scenemodule:start*/(await import('./scene-switch.js'))./*scenemodule:end*/createSceneSwitch;
    scenes=open(prog,{
      decode:unpackProgram,
      surface:()=>canvas,mount:mountEntry,requestSize,
      fault(error,scene,stage){
        // Startup checks join the first draw below. Only a running
        // foreground renderer can stop playback on its own failure.
        if(!wl.ready||bootFailed||rebuilding)return;
        diagnostics?.fail(error,{stage,scene});
        stopWith(String(error?.message??error));
      },
      // Hidden documents may still be driven by explicit simulation steps.
      // A suspended page must not publish, even in manual playback.
      busy:()=>away?'pagehide':frozen?'frozen':asleep&&!manual?'hidden':queue.length?'input':null,
      async init(p/*scenecarry:start*/,install/*scenecarry:end*/){
        initialize(p,await WebAssembly.instantiate(p.mod));/*scenecarry:start*/
        install?.(p);/*scenecarry:end*/p.X.init();applyOptions(p);p.inputs=ports(p);/*vectorfont:start*/
        if(groupFont)p.vectorFace=await prepareVectorFont(p);/*vectorfont:end*/
      },
      // Equal command words may still refer to different string tables.
      show(){lastHud.words=-1;R.redraw();guard(()=>drain(true));},
      publish(p,mounted,next,surface){
        if(stopped||bootFailed||rebuilding||!R?.alive)throw Error('Active world stopped during scene setup');
        const previous={world,renderer:R};
        if(world.api.paused)mounted.api.pause();
        bindCanvas(surface);
        /*vectorfont:start*/if(groupFont){
          showVectorFont(p.vectorFace,surface);
          p.vectorFace=undefined;
        }
        else /*vectorfont:end*/canvas.replaceWith(surface);
        releaseDrags();/*touch:start*/
        // Capture belongs to the old canvas until a successful swap.
        // Never transfer a held contact or its eventual up to another ABI.
        touches?.reset();touches=p.meta.touch?touchInput():null;
        /*touch:end*/canvas=surface;prog=p;world=mounted;R=next;
        wl.io=p.inputs.api;wl.world=world.api;
        /*dev*/ wl.renderer=R;wl.textures=R.textures;
        document.title=p.meta.title;
        prev=null;queue=[];acc=clock=0;pausedInput=undefined;last=performance.now();recoveryAttempts=0;
        return previous;
      }
    });
    wl.scenes=scenes.api;
    /*dev*/ wl.checkScene=scenes.check;
    addEventListener('pagehide',e=>{
      if(e.persisted)return;
      bootFailed=true;running=false;unschedule();activeGPU?.abort();
      world?.destroy();R?.destroy();scenes.close().catch(console.error);
    });
  }
/*scenes:end*/  if(meta.transparent)document.documentElement.style.background=document.body.style.background='transparent';
  vectorOnly = !prog.meta.universe && !prog.meta.batches.length && !prog.meta.sky && !prog.meta.layout.fog_regions;
  if (/*scenes:start*/!scenes && /*scenes:end*/!manual && !forced && !vectorOnly && q.get('quality') !== 'native') quality = qualityControl(prog.meta.budget.frame_ms);
  progress('正在初始化图形设备','Starting graphics');
  document.title = prog.meta.title; const t1 = performance.now(); await boot(); size(); const t2 = performance.now();
  let generation=opening(typeof prewarm!=='undefined'?prewarm:null);
  // The renderer now owns the warm promise, including late delivery.
  if(typeof prewarm!=='undefined')prewarm=null;
  const rendering=generation.ready;/*vectorfont:start*/
  if(meta.vectorFont){
    rendering.catch(()=>{});
    rootFace=await prepareVectorFont(prog);
    showVectorFont(rootFace);
  }
  if(meta.vectorFont||meta.scenes?.plan.vectorFont)addEventListener('pagehide',e=>{
    if(!e.persisted)clearVectorFont();
  });/*vectorfont:end*/
  if(diagnostics)diagnostics.stages.boot=t2-t1;
  /*inkready:start*/// An imprint needs measured glyph cells on the very first view. Let
  // embedded face loading overlap GPU setup, then use the final layout.
  // The unbundled development host also serves scenes with no story DOM.
  if(prog.storyView?.fontsReady){
    rendering.catch(()=>{}); // Await the same promise below, including any rejection.
    await prog.storyView.fontsReady;
    if(document.fonts)await document.fonts.ready;
  }
  /*inkready:end*/const firstLocal=[];
  /*demand:start*/// Only automatic playback can suspend a view before drawing it.
  // The first view runs synchronously before the device promise resumes.
  const visible=meta.materials?.length>1&&!manual&&!quality&&!meta.universe&&!meta.presentation&&
    !meta.scenes&&!meta.patches&&!meta.cinema&&!meta.vectorFont&&q.get('pipelines')==='visible'&&
    (typeof detail==='undefined'||!detail.some(row=>row[3]));
  /*demand:end*/if(prog.sections.detail/*demand:start*/||visible/*demand:end*/) {
    guard(()=>prog.X.view(0,canvas.width,canvas.height));
    /*demand:start*/if(visible&&!stopped)prog.visiblePipelines=true;
    /*demand:end*/// Start only the first camera's requests in parallel with compilation.
    /*demand:start*/if(prog.sections.detail)/*demand:end*/prog.sections.detail.request(false,firstLocal);
  }
  if(typeof embeddedImages!=='undefined'){
    const [,cache]=await Promise.all([rendering,Promise.all(embeddedImages)]);
    embeddedImages.length=0;
    if(diagnostics&&typeof mapDecodes!=='undefined'&&mapDecodes)
      for(const [id,ms,bytes] of mapDecodes)diagnostics.decoded(id,ms,bytes);
    prog.image=id=>{
      if(cache[id])return cache[id];
      const start=diagnostics?.clock();
      const data=cache[id]=inline($('map-'+id));
      diagnostics?.texture(id,'decode',start,data.byteLength);
      return data;
    };
  }else await rendering;
  /*demand:start*/delete prog.visiblePipelines;
  /*demand:end*/// The initial camera already selected these embedded pages. Join any
  // unfinished decompression before drawing. Network streams and speculative
  // residency requests continue independently.
  if(firstLocal.length&&prog.sections.detail.stats.pending)await Promise.all(firstLocal);
  let recovered=false,replay=false,drawn;
  for(;;){
    if(generation.lost){
      const {reason,message}=generation.lost;
      if(recovered)throw Object.assign(Error(message||'Device lost during startup recovery'),{code:'E_GPU_LOST'});
      R=null;
      prog.deviceRequest={phase:'recovery',lost:{reason,message}};
      try{generation=opening();await generation.ready;}
      finally{delete prog.deviceRequest;}
      recovered=true;
      if(generation.lost)continue;
    }
    diagnostics?.duration('rendererAndMaps',t2);
    /*dev*/ wl.load = { fetchCompile: t1 - t0, boot: t2 - t1, gpu: performance.now() - t2 };
    /*dev*/ wl.coldLoadMs = performance.now() - t0;
    progress('正在绘制第一帧','Drawing first frame');
    if(diagnostics)diagnostics.stages.firstDraw=diagnostics.clock();
    drawn=frame(0,replay||!!prog.sections.detail/*demand:start*/||visible/*demand:end*/,replay);
    if(diagnostics)diagnostics.stages.firstSubmit=diagnostics.clock();
    /*scenes:start*/if(scenes){
      // Queue completion does not validate resources allocated by the first
      // view. Join existing scopes without adding another queue fence.
      const done=R.device.queue.onSubmittedWorkDone();
      const stamp=diagnostics?done.then(()=>diagnostics.clock()):done;
      const result=await generation.wait(Promise.all([stamp,scenes.validate(canvas)]));
      if(diagnostics&&!generation.lost)diagnostics.stages.firstComplete=result[0];
    }else /*scenes:end*/if(R)await generation.wait(R.device.queue.onSubmittedWorkDone());
    if(!generation.lost)break;
    replay=true;
  }
  /*dev*/ if(recovered)wl.recovered++;
  if(diagnostics/*scenes:start*/&&!scenes/*scenes:end*/)diagnostics.stages.firstComplete=diagnostics.clock();
  /*dev*/ wl.navigationMs = performance.now();
  /*dev*/ wl.firstFrameMs = wl.navigationMs - t0;
  wl.ready = true;
  diagnostics?.ready(vectorOnly?'vector':drawn?'gpu':'skipped');
  $('boot').remove();
  if (!manual) start();
}
function initialize(prog,inst){
  prog.X = inst.exports; prog.mem = inst.exports.memory; prog.i32 = new Int32Array(prog.mem.buffer); prog.f32 = new Float32Array(prog.mem.buffer);
}
function applyOptions(prog){
  if (q.has('lod')) prog.f32[(prog.meta.layout.opts.addr >> 2) + 2] = +q.get('lod');
}
async function boot(signal) { // fresh memory; also the recovery path after a trap
  const start=diagnostics?.clock();
  const inst = await WebAssembly.instantiate(prog.mod);
  if(signal?.aborted)return;
  pausedInput=undefined;
  releaseDrags();
  initialize(prog,inst);
/*touch:start*/  touches?.reset();touches=prog.meta.touch?touchInput():null;
/*touch:end*/  stopped = null; $('trap').hidden = true; queue = []; acc = 0; clock = 0; guard(() => prog.X.init());
  diagnostics?.duration('wasmInstantiateAndInit',start);
  applyOptions(prog);
  if(prog.meta.ports||prog.meta.presentation){prog.inputs=ports(prog);wl.io=prog.inputs.api;}
  /*scenes:start*/scenes?.reset(prog);/*scenes:end*/
  /*story:start*/
  if(prog.meta.presentation){
    prog.storyView?.destroy();prog.story?.destroy();
    const [from,to]=prog.meta.rewind,mem=new Uint8Array(prog.mem.buffer,from,to-from),spec=prog.meta.presentation;
    const bridge={
      save:()=>({state:mem.slice(),queue:structuredClone(queue),clock,pointer:capturedPoint()/*touch:start*/,touch:touches?.save()/*touch:end*/}),/*touch:start*/
      validateTouches(s){touches?.validate(s);},/*touch:end*/
      restore:s=>{/*viewinputs:start*/viewEpoch++;/*viewinputs:end*/mem.set(s.state);queue=structuredClone(s.queue);/*touch:start*/touches?.restore(s.touch);/*touch:end*/restoreCapture(s.pointer);clock=s.clock;acc=0;R?.redraw();}
    };
    const story=prog.story=createStory(spec,{io:prog.inputs,ledger:spec.ledger?createLedger(spec.ledger):null,bridge,validate:checkValue,buildIdentity:prog.buildIdentity});
    // A page can leave or freeze while its Wasm or a restart is pending.
    const ui=prog.storyView=mountPresentation($('stage'),story,{away,frozen});
    /*imprints:start*/if(prog.meta.imprints/*layoutslots:start*/||prog.meta.layoutFits/*layoutslots:end*/)mountImprintView($('stage'),prog,ui);
    /*imprints:end*/wl.io=Object.freeze({...story.api,...ui.api});
  }
  /*story:end*/
}
// Do not wait for a lost driver's pending pipeline or queue promise.
// The race observes late rejections; gpu() discards obsolete successes.
function opening(warm){
  let lost;
  const signal=new Promise(ok=>{lost=ok;});
  const owner={lose(info){owner.lost=info;lost();},wait:task=>Promise.race([task,signal])};
  owner.ready=owner.wait(gpu(warm,owner));
  return owner;
}
function mountEntry(p,next,surface,prior){
    const [from,to]=p.meta.rewind,mem=new Uint8Array(p.mem.buffer,from,to-from);
    /*scenes:start*/const active=()=>!scenes||!rebuilding&&R===next&&next.alive&&p===prog&&mem.buffer===prog.mem.buffer;
    function checkActive(){if(!active())throw Error('Inactive world');}
    /*scenes:end*/
    const bridge={
      save(){/*scenes:start*/checkActive();/*scenes:end*/return {state:mem.slice(),queue:structuredClone(queue),clock,acc/*touch:start*/,touch:touches?.save()/*touch:end*/};},
      validate(s){/*scenes:start*/checkActive();/*scenes:end*//*touch:start*/touches?.validate(s);/*touch:end*/if(!(s?.state instanceof Uint8Array)||s.state.length!==mem.length||!Array.isArray(s.queue)||
        !Number.isFinite(s.clock)||!Number.isFinite(s.acc))throw Error('Invalid CPU snapshot');},
      restore(s,internal){/*scenes:start*/checkActive();/*scenes:end*//*viewinputs:start*/viewEpoch++;/*viewinputs:end*/mem.set(s.state);/*scenes:start*/scenes?.restore();/*scenes:end*/queue=structuredClone(s.queue);/*touch:start*/touches?.restore(s.touch);/*touch:end*/clock=s.clock;acc=internal?0:s.acc;pausedInput=undefined;last=performance.now();needsSize=true;},
      resetTime(){/*scenes:start*/if(!active())return;/*scenes:end*/last=performance.now();}
    };
    return mountWorld(p,next,surface,bridge,!!quality,prior);
}
// Transfer ownership before awaiting a device or a fresh Wasm instance.
// Superseded jobs can settle, but may no longer configure the canvas or publish.
let activeGPU,rebuilding=false,keepPaused=false,pausedInput,continuity;
// After startup, permit three replacement devices without a submitted
// frame. Completing pipeline setup alone is not evidence of progress.
const recoveryLimit=3;
let recoveryAttempts=0;
function resetResources(){
  const reset=[];
  if(prog.meta.cinema&&!world)reset.push('cinema-controls','temporal-history');
  if(prog.meta.textures)reset.push('texture-updates');
  return reset;
}
function claimGPU(recovery=false){
  // Preserve the playback intent and fractional simulation time, never
  // advance the old world's clock or consume its inputs during replacement.
  rebuilding=true;
  keepPaused=recovery&&(world?.api.paused??keepPaused);
  if(!recovery)continuity=null;
  unschedule();
  waiting=null;
  activeGPU?.abort();
  /*scenes:start*/if(scenes){scenes.retire();R?.destroy();}/*scenes:end*/
  if(world){
    try{if(recovery)continuity=world.handoff(resetResources());}
    finally{world.destroy();world=null;wl.world=null;}
  }
  activeGPU=new AbortController();
  return activeGPU.signal;
}
function failedGPU(e){
  diagnostics?.fail(e,{stage:'rebuild'});
  stopWith(String(e?.message??e));
}
async function gpu(warm,owner,signal) {
  if (vectorOnly){if(signal)resumePlayback();return;}
  signal??=claimGPU();
  let stage='createRenderer';
  const stale=()=>bootFailed||signal.aborted||owner?.lost;
  const next = await (/*scenes:start*/scenes?.renderer??/*scenes:end*/createRenderer)(canvas, prog, prog.files, async info => {
    // Releasing a failed prewarm device is intentional. Retrying here
    // would run the same invalid program and overwrite its diagnostic.
    if(stale())return;
    console.warn('GPU device lost, rebuilding:', info.message);
    diagnostics?.lost(info);/*touch:start*/touches?.cancelAll();/*touch:end*/
    /*dev*/ wl.lost++;
    if(owner&&!wl.ready){owner.lose(info);return;}
    let recovery;
    try{recovery=claimGPU(true);}
    catch(e){delete prog.deviceRequest;failedGPU(e);return;}
    const lost={reason:info.reason,message:info.message};
    if(recoveryAttempts>=recoveryLimit){
      delete prog.deviceRequest;
      failedGPU(Object.assign(Error('GPU recovery stopped during '+stage+' after '+recoveryAttempts+' attempts. '+(info.message||'')),
        {code:'E_GPU_LOST',details:{phase:'recovery',stage,lost,attempts:recoveryAttempts,limit:recoveryLimit}}));
      return;
    }
    recoveryAttempts++;
    const request=prog.deviceRequest={phase:'recovery',lost};
    try{
      await gpu(null,null,recovery);
      /*dev*/ if(!recovery.aborted)wl.recovered++;
    }catch(e){if(!recovery.aborted)failedGPU(e);}
    finally{if(prog.deviceRequest===request)delete prog.deviceRequest;}
  }, () => progress('正在编译材质与光照','Preparing materials and lighting'),warm,signal);
  if(stale()){next.destroy();return;}
  if(quality && prog.meta.output==='direct')next.gpuSampleInterval=8;
  if(prog.meta.universe){
    stage='mountWorld';
    let mounted;
    try{mounted=await mountEntry(prog,next,canvas,continuity);}
    catch(e){next.destroy();throw e;}
    if(stale()){mounted.destroy();next.destroy();return;}
    world=mounted;wl.world=world.api;
    continuity=null;
    if(keepPaused)world.api.pause();
  }
  stage='firstSubmit';
  R=next;
/*scenes:start*/  // A lost device retires the old queue's resize callback. Recheck the
  // latest CSS and DPR against the replacement, even in manual playback.
  if(scenes&&wl.ready&&(needsSize||prog.deviceRequest?.phase==='recovery'))size();
/*scenes:end*/  if(wl.ready&&prog.deviceRequest?.phase==='recovery'){
    let status=world?.api.recovery;
    if(!status){
      const reset=resetResources();
      status={partial:!!reset.length,reset,clock:'retained'};
    }
    diagnostics?.recovery(status);
    if(status.partial)console.warn('W_GPU_STATE_RESET',status);
  }
  resumePlayback();
  /*dev*/ wl.renderer = R;
  /*dev*/ wl.textures=R.textures;
}
function stopWith(message){
  /*scenes:start*/scenes?.cancel();/*scenes:end*/
  stopped=message;console.error('UnoriWorldLang trap: ' + stopped);
/*touch:start*/  touches?.reset();
/*touch:end*/  $('trap').hidden=false;$('trapmsg').textContent=stopped;return false;
}
function guard(f) {
  if (stopped) return false;
  try { f(); return true; } catch (e) {
    const s = prog.meta.sites[prog.i32[0] - 1];
    diagnostics?.fail(e,{stage:s?'author':'execution',site:s?{line:s.line,col:s.col,message:s.msg}:null});
    return stopWith(s ? (s.path ? `${s.msg}\n${s.path}:${s.line}:${s.col}` : s.msg) : String(e.message ?? e));
  }
}
let deliver = () => { for (const [f, ...a] of queue) guard(() => prog.X[f](...a)); queue = []; };
const tick = () => {/*viewinputs:start*/
  viewEpoch++;/*viewinputs:end*/
  if(world?.api.paused){deliver();drain();/*scenes:start*/if(!stopped&&R?.alive)scenes?.observe();/*scenes:end*/return;}
  /*story:start*/if(prog.story){
    if(!guard(()=>prog.story.advance(prog.meta.tick)))return;
  }else /*story:end*/prog.inputs?.advance(prog.meta.tick);
  deliver();
  if(guard(()=>prog.X.tick())){
/*touch:start*/    if(touches&&prog.i32[prog.meta.touch.reset>>2]){
      prog.i32[prog.meta.touch.reset>>2]=0;
      touches.reset();
    }
/*touch:end*/    clock+=prog.meta.tick;
    if(world)guard(()=>world.tick());/*scenes:start*/
    if(!stopped&&R?.alive)scenes?.observe();/*scenes:end*/
  }
  drain();
};
/*viewinputs:start*/// Only programs with view-dependent compute inputs need this ordering.
// A concurrent restore, manual view, tick or resize invalidates an
// in-flight view. The compute adapter independently checks its keys.
let viewEpoch=0;
function evaluateView(alpha){
  viewEpoch++;
  return guard(()=>prog.X.view(alpha,canvas.width,canvas.height));
}
/*viewinputs:end*/function frame(alpha,prepared=false,replay=false) {
  if (stopped||rebuilding||world?.pending) return false;/*framemath:start*/
  const commit=R?.commitFrame;
  try{/*framemath:end*/
  if(world){if(world.api.paused)alpha=0; /*viewinputs:start*/
    if(!prepared&&prog.meta.compute?.viewInputs){
      if(!evaluateView(alpha))return false;
      prepared=true;
    }
    /*viewinputs:end*/if(!guard(()=>world.before(/*framemath:start*//*scenes:start*/!scenes&&/*scenes:end*/true/*framemath:end*/)))return false;}
  if (!prepared && !guard(() => prog.X.view(alpha, canvas.width, canvas.height))) return false;
  const morph=prog.sections.detail?.request();
  // A submission lost in flight has already consumed this view's HUD.
  if(!replay)drain(true);
  let drawn;
  /*scenes:start*/if(scenes)drawn=scenes.frame(R,clock+alpha*prog.meta.tick,morph,wl.ready);
  else /*scenes:end*/if(prog.meta.textures||(!manual&&(prog.meta.universe?.geometryBytes||prog.meta.layout.ray_colors)))guard(()=>{drawn=R?.frame(clock + alpha * prog.meta.tick,undefined,morph);});
  else drawn=R?.frame(clock + alpha * prog.meta.tick,undefined,morph);
  if(drawn)recoveryAttempts=0;
  /*story:start*/if(!replay)prog.storyView?.frame();/*story:end*/
  world?.after();
  return !!drawn;/*framemath:start*/
  }finally{commit?.();}/*framemath:end*/
}

const lastHud=new WordSpan();
function drain(draw) {
  const L = prog.meta.layout, { i32, f32 } = prog, a = L.cmd.addr >> 2, count = L.cmd_n.addr >> 2, n = i32[count];
  if (!draw && !n) return;
  if(draw&&!lastHud.update(i32,a,n)){i32[count]=0;return;}
  for (const line of drainCommands(i32, f32, L, prog.meta.strings, draw ? layer : null).prints) console.log(line);
}

// ---- input: queued and delivered at the start of the next tick, in arrival order
const pt = e => { const b = canvas.getBoundingClientRect(), k = 2 / b.height; return [(e.clientX - b.left - b.width / 2) * k, -(e.clientY - b.top - b.height / 2) * k, k]; }; let prev = null;
const point = (kind, e, dy = 0) => { const [x, y] = pt(e), d = kind === 0 && prev ? [x - prev[0], y - prev[1]] : [0, dy]; prev = [x, y]; queue.push(['pointer', kind, x, y, d[0], d[1], e.button ?? 0]); };
/*touch:start*/// Physical contacts opt in as a group. A touch never drives the legacy
// single-pointer drag or pinch interpreter in the same input stream.
let touches;
function touchInput(){
  const active=new Map();
  let next=1;
  const valid=id=>Number.isInteger(id)&&id>0&&id<=2147483647;
  const finite=x=>typeof x==='number'&&Number.isFinite(Math.fround(x));
  const push=(kind,{id,x,y},dx=0,dy=0)=>queue.push(['touch',kind,id,x,y,dx,dy]);
  function release(raw){
    active.delete(raw);
    try{if(canvas.hasPointerCapture(raw))canvas.releasePointerCapture(raw);}catch{}
  }
  function cancel(raw){
    const p=active.get(raw);
    if(p){push(3,p);release(raw);}
  }
  function cancelAll(){for(const raw of active.keys())cancel(raw);}
  function reset(){for(const raw of active.keys())release(raw);next=1;}
  function allocate(){
    // A physical ID can be reused immediately. Only recycle a language
    // ID on positive i32 wrap, and never while its owner is still active.
    for(;;){
      const id=next;
      next=id===2147483647?1:id+1;
      let held=false;
      for(const p of active.values())if(p.id===id){held=true;break;}
      if(!held)return id;
    }
  }
  function event(kind,e){
    const raw=e.pointerId,old=active.get(raw);
    if(!old&&e.pointerType!=='touch')return false;
    if(stopped||kind===3){cancel(raw);return true;}
    if(kind===1&&old)return true; // Duplicate down.
    if(kind!==1&&!old)return true; // Orphan move/end.
    const [x,y]=pt(e);
    if(!finite(x)||!finite(y)){cancel(raw);return true;}
    if(kind===1){
      const p={id:allocate(),x,y};
      active.set(raw,p);
      push(1,p);diagnostics?.accepted(e,queue.at(-1));
      try{
        canvas.setPointerCapture(raw);
        if(!canvas.hasPointerCapture(raw))cancel(raw);
      }catch{cancel(raw);}
    }else if(kind===0){
      const dx=x-old.x,dy=y-old.y;
      if(!finite(dx)||!finite(dy)){cancel(raw);return true;}
      old.x=x;old.y=y;
      push(0,old,dx,dy);
    }else{
      push(2,{id:old.id,x,y});
      release(raw);
    }
    return true;
  }
  function lost(raw){
    if(!active.has(raw))return;
    // A queued loss for a recycled browser ID must not cancel a new capture.
    try{if(canvas.hasPointerCapture(raw))return;}catch{}
    cancel(raw);
  }
  function save(){return {next,points:Array.from(active.values(),p=>({...p}))};}
  function validate(s){
    const t=s?.touch,seen=new Set();
    if(!valid(t?.next)||!Array.isArray(t.points)||!Array.isArray(s.queue))throw Error('Invalid touch snapshot');
    for(const p of t.points){
      if(!valid(p?.id)||seen.has(p.id)||!finite(p.x)||!finite(p.y))throw Error('Invalid touch point');
      seen.add(p.id);
    }
    for(const row of s.queue)if(row?.[0]==='touch'){
      const [,kind,id,x,y,dx,dy]=row;
      const complete=row.length===7&&finite(dx)&&finite(dy)||kind!==0&&row.length===5;
      if(!complete||![0,1,2,3].includes(kind)||!valid(id)||!finite(x)||!finite(y))throw Error('Invalid queued touch');
    }
  }
  function restore(t){
    reset();
    next=t.next;
    // The restored input queue comes first. Native captures cannot rewind.
    for(const p of t.points)push(3,p);
  }
  return {event,lost,cancelAll,reset,save,validate,restore};
}
for(const type of ['resize','orientationchange'])addEventListener(type,()=>touches?.cancelAll());
/*touch:end*//*story:start*/
// WorldLang's existing pointer ABI has one active drag. Additional contacts
// own their own captures and generate zoom without starting another drag.
const contacts=new Map();
let primary=null,multi=false;
function capturedPoint(){
  const active=contacts.get(primary);
  return active?pt(active).slice(0,2):null;
}
function restoreCapture(saved){
  for(const id of contacts.keys())if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
  contacts.clear();primary=null;prev=null;multi=false;
  if(saved)queue.push(['pointer',2,...saved,0,0,-1]);
}
function beginContact(e){
  if(contacts.has(e.pointerId))return;
  if(!contacts.size&&!e.isPrimary)return;
  canvas.setPointerCapture(e.pointerId);
  contacts.set(e.pointerId,e);
  if(contacts.size===1){
    primary=e.pointerId;multi=false;point(1,e);diagnostics?.accepted(e,queue.at(-1));
  }else multi=true;
}
function moveContact(e){
  if(!contacts.has(e.pointerId)){
    if(!contacts.size&&e.isPrimary&&e.target===canvas)point(0,e);
    return;
  }
  const old=contacts.get(e.pointerId);
  contacts.set(e.pointerId,e);
  if(!multi){point(0,e);return;}
  if(contacts.size!==2||primary===null)return;
  const other=[...contacts.values()].find(p=>p.pointerId!==e.pointerId);
  if(e.pointerType!=='touch'||other.pointerType!=='touch')return;
  const distance=p=>Math.max(4,Math.hypot(p.clientX-other.clientX,p.clientY-other.clientY));
  const dy=Math.log(distance(old)/distance(e))*8;
  if(dy)point(3,{clientX:(e.clientX+other.clientX)/2,clientY:(e.clientY+other.clientY)/2},dy);
}
function endContact(e,cancel){
  if(!contacts.delete(e.pointerId))return;
  if(e.pointerId===primary){
    point(2,cancel||multi?{clientX:e.clientX,clientY:e.clientY,button:-1}:e);
    primary=null;
  }
  if(!contacts.size)multi=false;
}
canvas.addEventListener('lostpointercapture',e=>endContact(e,true));
/*story:end*/
// Retain only the coordinates, never browser events or DOM targets. The
// legacy pointer ABI already uses button -1 for an interrupted gesture.
const drags=new Map();
function abortDrag(id){
  const p=drags.get(id);
  if(!p)return;
  drags.delete(id);
  queue.push(['pointer',2,p[0],p[1],0,0,-1]);
  try{if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);}catch{}
}
function releaseDrags(){
  for(const id of drags.keys())abortDrag(id);
  /*story:start*/if(prog?.story)restoreCapture(capturedPoint());/*story:end*/
  prev=null;
}
addEventListener('pointermove',e=>{
  /*touch:start*/if(touches?.event(0,e))return;/*touch:end*//*story:start*/if(prog?.story)return moveContact(e);/*story:end*/
  /*scenes:start*/if(scenes&&e.buttons&&!drags.has(e.pointerId))return;/*touch:start*/
  if(scenes&&e.pointerType==='touch'&&!drags.has(e.pointerId))return;/*touch:end*//*scenes:end*/
  point(0,e);if(drags.has(e.pointerId))drags.set(e.pointerId,prev);
});
function bindCanvas(surface){
surface.addEventListener('lostpointercapture',e=>{
  /*scenes:start*/if(surface!==canvas)return;/*scenes:end*//*touch:start*/
  touches?.lost(e.pointerId);/*touch:end*/
  if(drags.has(e.pointerId)&&!surface.hasPointerCapture(e.pointerId))abortDrag(e.pointerId);
});
surface.addEventListener('pointerdown',e=>{
  /*scenes:start*/if(surface!==canvas)return;/*scenes:end*/
  /*touch:start*/if(touches?.event(1,e))return;/*touch:end*//*story:start*/if(prog?.story)return beginContact(e);/*story:end*/
  point(1,e);diagnostics?.accepted(e,queue.at(-1));drags.set(e.pointerId,prev);
  try{surface.setPointerCapture(e.pointerId);}catch{abortDrag(e.pointerId);}
});
surface.addEventListener('wheel', e => { /*scenes:start*/if(surface!==canvas)return;/*scenes:end*/e.preventDefault(); point(3, e, e.deltaY / 100); }, { passive: false });
surface.addEventListener('contextmenu', e => e.preventDefault());
}
bindCanvas(canvas);
addEventListener('pointerup',e=>{ /*touch:start*/if(touches?.event(2,e))return;/*touch:end*//*story:start*/if(prog?.story)return endContact(e,false);/*story:end*/ if(drags.delete(e.pointerId))point(2,e); });
addEventListener('pointercancel',e=>{ /*touch:start*/if(touches?.event(3,e))return;/*touch:end*//*story:start*/if(prog?.story)return endContact(e,true);/*story:end*/ abortDrag(e.pointerId); });
const key = down => e => {/*scenes:start*/
  if(scenes&&!scenes.key(e,down))return;/*scenes:end*/
  /*boundkeys:start*/if(down&&prog?.meta.presentation?.boundKeys?.includes(e.code)){
    if(e.ctrlKey||e.altKey||e.metaKey||e.defaultPrevented||
      e.target.closest?.('input,select,textarea,[contenteditable]')||
      (e.code==='Space'||e.code==='Enter')&&e.target.closest?.('button'))return;
    if(e.repeat){e.preventDefault();return;}
  }
  /*boundkeys:end*/if(world&&e.code===prog.meta.universe.pauseKey){
    e.preventDefault();if(down&&!e.repeat)world.api.pause(!world.api.paused);return;
  }
  if (stopped && down && e.code === 'Enter') return restart(true); const s = prog?.meta.keys[e.code]; if (s === undefined) return; e.preventDefault(); queue.push(['key', s, down]);if(down)diagnostics?.accepted(e,queue.at(-1)); };
function releaseInputs(){
  releaseDrags();
  /*touch:start*/touches?.cancelAll();/*touch:end*/
  /*scenes:start*/if(scenes){
    for(const code of scenes.blur()){
      const slot=prog.meta.keys[code];
      if(slot!==undefined)queue.push(['key',slot,0]);
    }
    return;
  }/*scenes:end*/
  for(const s of Object.values(prog?.meta.keys??{}))queue.push(['key',s,0]);
}
addEventListener('keydown', key(1));addEventListener('keyup', key(0));
addEventListener('blur',releaseInputs);
$('restart').onclick = () => restart(true);
const restart = async (ui=false) => {
  if(!wl.ready)return;
  const signal=claimGPU();
  recoveryAttempts=0;
  delete prog.deviceRequest;
  try{
    await boot(signal);
    if(!signal.aborted)await gpu(null,null,signal);
  }catch(e){
    if(signal.aborted)return;
    failedGPU(e);
    if(!ui)throw e;
  }
};

function size() {
  needsSize = false;
  density = devicePixelRatio;
  const aspect = prog?.meta.aspect;
  const cssWidth = aspect ? Math.min(innerWidth, innerHeight * aspect) : innerWidth;
  const cssHeight = aspect ? Math.min(innerHeight, innerWidth / aspect) : innerHeight;
  if (aspect) {
    $('stage').style.width = cssWidth + 'px';
    $('stage').style.height = cssHeight + 'px';
  }
  const [w,h] = forced ?? [Math.max(1,cssWidth) * density, Math.max(1,cssHeight) * density];
  const scale = forced ? 1 : Math.min(1, 4096 / Math.max(w,h), Math.sqrt(8294400 / (w*h))) * (world?.scale ?? quality?.scale ?? 1);
  const width = Math.max(4, Math.round(w*scale)), height = Math.max(4, Math.round(h*scale));
  if(diagnostics)requestedViewport={width,height,cssWidth,cssHeight,density,scale,forced:!!forced};
  if (canvas.width !== width || canvas.height !== height) {
/*scenes:start*/    if(scenes&&R?.alive&&!scenes.viewport(R,width,height))return;
/*scenes:end*/    canvas.width = width; canvas.height = height;
    R?.redraw();
  }
  /*story:start*/prog?.story?.setAspect(width/height);/*story:end*/
  hud.setAttribute('viewBox', `0 0 ${720 * width / height} 720`);
}
function requestSize(){if(running/*scenes:start*/||scenes&&wl.ready&&rebuilding/*scenes:end*/)needsSize=true;else size();}
addEventListener('resize',requestSize);
function unschedule(){
  if(request!=null)cancelAnimationFrame(request);
  request=null;
}
function schedule(){
  if(!running||asleep||rebuilding||request!=null||(waiting&&waiting===world)/*demand:start*/||(waiting&&waiting===R)/*demand:end*/)return;
  last=performance.now();
  request=requestAnimationFrame(loop);
}
function resumePlayback(){rebuilding=false;schedule();}
function start(){if(!running){running=true;schedule();}}
// Page visibility, BFCache and freeze can overlap in either order. Retain
// the caller's play/stop intent and fractional tick across all three.
function lifecycle(e){
  if(e.type==='pagehide')away=true;
  if(e.type==='pageshow')away=false;
  if(e.type==='freeze')frozen=true;
  if(e.type==='resume')frozen=false;
  const hidden=away||frozen||!!document.hidden;
  diagnostics?.activity(e.type,away,frozen,!!document.hidden,e.persisted);
  // A second hide signal can follow a late pointerdown or a restore.
  // Release any newly captured inputs even when the clock was suspended.
  if(hidden)releaseInputs();
  /*scenes:start*/// A page can resume into an already hidden document. The automatic
  // clock still sleeps, but a manual transaction can now recheck its owner.
  scenes?.wake();/*scenes:end*/
  if(asleep===hidden)return;
  asleep=hidden;
  if(hidden)unschedule();
  else{needsSize=true;R?.redraw();schedule();}
}
for(const name of ['visibilitychange','freeze','resume'])document.addEventListener?.(name,lifecycle);
for(const name of ['pagehide','pageshow'])addEventListener(name,lifecycle);
// A pending simulation read or view preparation may outlive a background
// interval. Never consume the next tick until the old operation settles.
function continueLoop(owner,current){
  if(waiting!==owner)return false;
  waiting=null;
  if(request!==current){schedule();return false;}
  return running&&!asleep&&!rebuilding;
}
/*dev:start*/
/*demand:start*/// The inspection calls below are synchronous or can replace the
// live view. They cannot interleave with a suspended automatic view.
function checkInspection(){
  if(R?.prepareSurfaces)throw Error('Use ?manual=1 for inspection with all material pipelines ready');
}
/*demand:end*/function interrupted(stage,remaining){
  const status={ok:false,code:'E_GPU_NOT_READY',details:{stage,remaining},
    message:stage+' interrupted by device replacement'+(remaining==null?'':'. Remaining steps: '+remaining)};
  diagnostics?.fail(status);
  console.warn(status.code,status.message);
  return status;
}
function resumeSteps(n){
  const owner=world;
  return settleTick().then(ok=>ok?wl.step(n):owner===world?undefined:interrupted('step',n));
}
/*dev:end*/
// A tick stays synchronous unless a .wl readback was actually requested.
// Consume the result before the next simulation step or the next view.
async function settleTick(){
  const owner=world,signal=activeGPU.signal;
  let cancel;
  const retired=new Promise(ok=>{cancel=()=>ok();signal.addEventListener('abort',cancel,{once:true});});
  try{await Promise.race([owner.pending,retired]);}
  catch(e){if(world===owner)guard(()=>{throw e;});}
  finally{signal.removeEventListener('abort',cancel);}
  return owner===world&&!stopped;
}
async function loop(now) {
  if (!running||asleep||rebuilding) return;
  const t = performance.now();
  const dt = (now - last) / 1000; last = now;
  const elapsed=Math.min(Math.max(dt,0),0.1);
  const current=request;let wait=0;
  // Preserve the input cadence without advancing the simulation's fraction.
  if(world?.api.paused){
    pausedInput=(pausedInput??acc)+elapsed;
    while(pausedInput>=prog.meta.tick){pausedInput-=prog.meta.tick;tick();}
  }else{
    pausedInput=undefined;
    acc+=elapsed;
    while (acc >= prog.meta.tick) {
      acc -= prog.meta.tick; tick();
      if(world?.pending){
        const owner=waiting=world,before=performance.now();await settleTick();wait+=performance.now()-before;
        if(!continueLoop(owner,current))return;
        if(stopped)break;
      }
    }
  }
  /*viewinputs:start*/let staged;
  /*viewinputs:end*//*liveframe:start*/if(!stopped&&world?.api.compute?.prepareFrame&&!world.api.paused&&R.alive){
    /*viewinputs:start*/if(prog.meta.compute?.viewInputs){
      if(needsSize||density!==devicePixelRatio)size();
      if(evaluateView(acc/prog.meta.tick))staged={owner:world,epoch:viewEpoch};
    }
    /*viewinputs:end*/const owner=waiting=world,before=performance.now();
    try{/*viewinputs:start*/if(!stopped)/*viewinputs:end*/await owner.api.compute.prepareFrame();}
    catch(e){if(owner===world)guard(()=>{throw e;});}
    wait+=performance.now()-before;
    if(!continueLoop(owner,current))return;
  }
  /*liveframe:end*//*viewinputs:start*/const viewed=staged&&staged.owner===world&&staged.epoch===viewEpoch&&
    !world.api.paused&&!needsSize&&density===devicePixelRatio;
  /*viewinputs:end*/if (needsSize || density !== devicePixelRatio) size();
  if (!stopped && (vectorOnly || R.alive)) {
    /*prepared:start*/let prepared=/*viewinputs:start*/viewed||/*viewinputs:end*/false;
    /*prepared:end*//*demand:start*/if(R?.prepareSurfaces){
      const owner=R;
      prepared=guard(()=>prog.X.view(acc/prog.meta.tick,canvas.width,canvas.height));
      const work=prepared&&owner.prepareSurfaces();
      if(work){
        waiting=owner;
        const before=performance.now();
        try{await work;}
        catch(e){if(owner===R&&owner.alive)guard(()=>{throw e;});}
        wait+=performance.now()-before;
        if(!continueLoop(owner,current)||owner!==R||!owner.alive)return;
      }
    }
    /*demand:end*/const drawn = frame(acc / prog.meta.tick/*prepared:start*/,prepared/*prepared:end*/);
    if (world?world.report(Math.max(0,performance.now()-t-wait),dt*1000,wait):quality?.update(dt * 1000, R.gpuTimes.at(-1), drawn)) needsSize = true;
  }
  /*dev*/ wl.cpu.push(performance.now() - t); wl.intervals.push(dt * 1000); if (wl.cpu.length > 4000) { wl.cpu.shift(); wl.intervals.shift(); }
  diagnostics?.frame(dt*1000,performance.now()-t);
  request = requestAnimationFrame(loop);
}
// Only a successfully delivered batch qualifies. Preserve the original
// input/dispatch functions when diagnostics are disabled. A replacement
// Wasm memory cannot be evidence for input delivered to its predecessor.
if(diagnostics){
  const send=deliver,draw=frame,owners=new WeakSet();
  deliver=()=>{
    if(!queue.length||stopped)return send();
    const kind=queue[0][0],count=queue.length,accepted=diagnostics.includes(queue),start=diagnostics.clock();
    send();
    if(!stopped){
      diagnostics.batch(kind,count,start,accepted);
      if(accepted){owners.add(prog.mem);deliver=send;}
    }
  };
  frame=(alpha,prepared=false,replay=false)=>{
    const submitted=draw(alpha,prepared,replay);
    if(submitted&&owners.has(prog.mem)){
      diagnostics.submitted();
      frame=draw;
    }
    return submitted;
  };
}
// Inspection hook for the test and benchmark tools. It can step, sample and read; it cannot change program logic.
const wl = window.wl = {
  ready: false,
  /*dev:start*/
  lost: 0, recovered: 0, cpu: [], intervals: [], get prog() { return prog; }, get renderScale() { return world?.scale??quality?.scale ?? 1; }, get trap() { return stopped; }, start, stop() { running = false; unschedule(); }, step(n) {
    /*demand:start*/checkInspection();
    /*demand:end*/if(rebuilding)return interrupted('step',n);
    if(world?.pending)return resumeSteps(n);
    for(let i=0;i<n;i++){
      tick();
      if(world?.pending)return resumeSteps(n-i-1);
    }
  }, frame/*demand:start*/(...args){checkInspection();return frame(...args);}/*demand:end*/, push: (...e) => queue.push(e), restart,
  opts(o) { const p = prog.meta.layout.opts.addr >> 2; if ('px' in o) prog.f32[p] = o.px; if ('cull' in o) prog.f32[p + 1] = o.cull; if ('lod' in o) prog.f32[p + 2] = o.lod; R?.redraw(); },
  async pixels(alpha = 0) { if (!R) throw new Error('Vector scenes have no 3D pixels');
    /*demand:start*/checkInspection();
    /*demand:end*/if(rebuilding||!R.alive)return interrupted('pixels');
    const owner=R;
    const result=await owner.readback(current=>{
      const prepare=()=>{
        if(!current()||owner!==R)return;
        /*viewinputs:start*/if(prog.meta.compute?.viewInputs){
          if(world.api.paused)alpha=0;
          if(!evaluateView(alpha))return;
          world.before();
        }else{/*viewinputs:end*/world?.before();guard(() => prog.X.view(alpha, canvas.width, canvas.height));/*viewinputs:start*/}/*viewinputs:end*/
        drain(true);
        const time=clock+alpha*prog.meta.tick,detail=prog.sections.detail?.request(true);
        return detail?.then?detail.then(()=>time):time;
      };
      return world?.pending?settleTick().then(prepare):prepare();
    });
    if(rebuilding||owner!==R||!owner.alive||result?.code==='E_GPU_NOT_READY')return interrupted('pixels');
    return result; },
  state(n) { const s = prog.meta.state[n], A = /i32|bool/.test(s.type) ? prog.i32 : prog.f32, v = Array.from(A.subarray(s.addr >> 2, (s.addr >> 2) + s.words)); return v.length === 1 ? v[0] : v; },
  hash() { const [a, b] = prog.meta.stateRange; let h = 2166136261; for (let i = a >> 2; i < b >> 2; i++) h = Math.imul(h ^ prog.i32[i], 16777619); return (h >>> 0).toString(16); },
  stats() { const p = prog.meta.layout.stats.addr >> 2, s = Array.from(prog.i32.subarray(p, p + 20)), v = k => ({ instances: s[k * 4], triangles: s[k * 4 + 1], draws: s[k * 4 + 2], nodes: s[k * 4 + 3] }); const views = prog.meta.output==='direct'?[v(0)]:[0, 1, 2, 3].map(v); if (prog.meta.reflection) views.push(v(4)); return { views, triangles: views.reduce((a,x)=>a+x.triangles,0), draws: views.reduce((a,x)=>a+x.draws,0), dynamic: prog.i32[prog.meta.layout.n_dyn.addr >> 2], lodPx: prog.f32[(prog.meta.layout.opts.addr >> 2) + 3] }; },
  /*dev:end*/
};
if(diagnostics)wl.diagnostics=()=>{
  const data=diagnostics.report(prog,R,world?.api/*scenes:start*/,scenes?.api/*scenes:end*/);
  data.viewport.request=requestedViewport?{...requestedViewport}:null;
  data.viewport.canvas=vectorOnly?null:{width:canvas.width,height:canvas.height};
  return data;
};
load().catch(e => {
  diagnostics?.fail(e,{stage:'load'});
  bootFailed=true;/*vectorfont:start*/
  clearVectorFont();/*vectorfont:end*/
  activeGPU?.abort();
  world?.destroy();R?.destroy();/*scenes:start*/scenes?.close().catch(console.error);/*scenes:end*/
  if(typeof prewarm!=='undefined' && prewarm)prewarm.then(({dev})=>dev.destroy(),()=>{});
  console.error(e); $('boot').textContent = e.message; $('boot').className = 'err'; });
