// Thin host: loads one compiled .wasm, feeds input and time, copies buffers out. All behaviour lives in the module.
import { createRenderer } from './render.js';
import { drainCommands, vectorLayer, WordSpan } from './vector.js';
import {ports} from './ports.js';
import { qualityControl } from './quality.js';
const $ = id => document.getElementById(id), q = new URLSearchParams(location.search), canvas = $('gpu'), hud = $('hud'), layer = vectorLayer(hud);
const t0 = performance.now(), dec = new TextDecoder(), manual = q.has('manual');
const dims = q.get('size')?.match(/^(\d{1,4})x(\d{1,4})$/)?.slice(1).map(Number);
const forced = dims?.every(n => n >= 4 && n <= 4096) && dims[0]*dims[1] <= 8294400 ? dims : null;
let world, bootFailed=false;
let quality, density, vectorOnly, needsSize, request;
let prog, R, queue = [], acc = 0, last = 0, stopped = null, clock = 0, running = false;

function inline(node) {
  const bytes=Uint8Array.fromBase64 ? Uint8Array.fromBase64(node.textContent)
    : Uint8Array.from(atob(node.textContent), c => c.charCodeAt(0));
  node.remove();
  return bytes;
}
const unzip=bytes=>new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
function unplane(a,stride) {
  const out = new Uint8Array(a.length);
  let k=0;
  for (let i=0;i<stride;i++) {
    let value=0;
    for (let j=i;j<a.length;j+=stride) out[j]=value+=a[k++];
  }
  return out;
}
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
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')+'.wlp'!==url)throw Error('geometry hash mismatch');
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
    if(!manual && R)fading.set(id,null);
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
    request(wait=false) {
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
async function load() {
  progress('正在读取场景','Reading scene');
  const [bin, post] = await assets();
  const mod = await WebAssembly.compile(bin), sec = n => WebAssembly.Module.customSections(mod, 'world.' + n)[0];
  const meta = JSON.parse(dec.decode(sec('meta')));
  const cold=sec('cold');
  function mesh(name,stride) {
    const bytes = sec(name);
    if (!meta.deltaPlanes) return bytes;
    const packed=unplane(new Uint8Array(bytes),stride);
    if(!cold || (name!=='vertices' && name!=='parents'))return packed.buffer;
    const mask=new Uint8Array(cold),out=new Uint32Array(meta.vertices*stride/4);
    const source=new Uint32Array(packed.buffer);
    let k=0;
    for(let i=0;i<mask.length;i++)if(!mask[i]){
      for(let j=i*stride/4;j<(i+1)*stride/4;j++)out[j]=source[k++];
    }
    return out.buffer;
  }
  prog = { mod, meta, sections: { dfg:sec('dfg'), skin:meta.rigs && sec('skin'), wgsl: dec.decode(sec('wgsl')), light: meta.lightGrid && sec('light'), transfer:meta.transport && mesh('transfer',4), parents:mesh('parents',4), vertices: mesh('vertices',32), indices: mesh('indices',meta.indexFormat==='uint16'?2:4) }, files: { post } };
  if(typeof detail!=='undefined' && detail.length) prog.sections.detail=detailCache(detail,prog);
  if(meta.transparent)document.documentElement.style.background=document.body.style.background='transparent';
  vectorOnly = !prog.meta.universe && !prog.meta.batches.length && !prog.meta.sky && !prog.meta.layout.fog_regions;
  if (!manual && !forced && !vectorOnly && q.get('quality') !== 'native') quality = qualityControl(prog.meta.budget.frame_ms);
  progress('正在初始化图形设备','Starting graphics');
  document.title = prog.meta.title; const t1 = performance.now(); await boot(); size(); const t2 = performance.now(); const rendering=gpu(typeof prewarm!=='undefined'?prewarm:null);
  /*inkready:start*/// An imprint needs measured glyph cells on the very first view. Let
  // embedded face loading overlap GPU setup, then use the final layout.
  rendering.catch(()=>{}); // Await the same promise below, including any rejection.
  await prog.storyView.fontsReady;
  if(document.fonts)await document.fonts.ready;
  /*inkready:end*/if(prog.sections.detail) {
    guard(()=>prog.X.view(0,canvas.width,canvas.height));
    // Start only the first camera's requests in parallel with compilation.
    prog.sections.detail.request();
  }
  if(typeof embeddedImages!=='undefined'){
    const [,cache]=await Promise.all([rendering,Promise.all(embeddedImages)]);
    embeddedImages.length=0;
    prog.image=id=>cache[id]??=inline($('map-'+id));
  }else await rendering;
  if(typeof prewarm!=='undefined')prewarm=null;
  /*dev*/ wl.load = { fetchCompile: t1 - t0, boot: t2 - t1, gpu: performance.now() - t2 };
  /*dev*/ wl.coldLoadMs = performance.now() - t0;
  progress('正在绘制第一帧','Drawing first frame');
  frame(0,!!prog.sections.detail);
  if (R) await R.device.queue.onSubmittedWorkDone();
  /*dev*/ wl.navigationMs = performance.now();
  /*dev*/ wl.firstFrameMs = wl.navigationMs - t0;
  wl.ready = true;
  $('boot').remove();
  if (!manual) start();
}
async function boot() { // fresh memory; also the recovery path after a trap
  const inst = await WebAssembly.instantiate(prog.mod); prog.X = inst.exports; prog.mem = inst.exports.memory; prog.i32 = new Int32Array(prog.mem.buffer); prog.f32 = new Float32Array(prog.mem.buffer);
  stopped = null; $('trap').hidden = true; queue = []; acc = 0; clock = 0; guard(() => prog.X.init());
  if (q.has('lod')) prog.f32[(prog.meta.layout.opts.addr >> 2) + 2] = +q.get('lod');
  if(prog.meta.ports||prog.meta.presentation){prog.inputs=ports(prog);wl.io=prog.inputs.api;}
  /*story:start*/
  if(prog.meta.presentation){
    prog.storyView?.destroy();prog.story?.destroy();
    const [from,to]=prog.meta.rewind,mem=new Uint8Array(prog.mem.buffer,from,to-from),spec=prog.meta.presentation;
    const bridge={
      save:()=>({state:mem.slice(),queue:structuredClone(queue),clock,pointer:capturedPoint()}),
      restore:s=>{/*viewinputs:start*/viewEpoch++;/*viewinputs:end*/mem.set(s.state);queue=structuredClone(s.queue);restoreCapture(s.pointer);clock=s.clock;acc=0;R?.redraw();}
    };
    const story=prog.story=createStory(spec,{io:prog.inputs,ledger:spec.ledger?createLedger(spec.ledger):null,bridge,validate:checkValue});
    const ui=prog.storyView=mountPresentation($('stage'),story);
    /*imprints:start*/if(prog.meta.imprints/*layoutslots:start*/||prog.meta.layoutFits/*layoutslots:end*/)mountImprintView($('stage'),prog,ui);
    /*imprints:end*/wl.io=Object.freeze({...story.api,...ui.api});
  }
  /*story:end*/
}
async function gpu(warm) {
  if (vectorOnly) return;
  R = await createRenderer(canvas, prog, prog.files, async info => {
    // Releasing a failed prewarm device is intentional. Retrying here
    // would run the same invalid program and overwrite its diagnostic.
    if(bootFailed)return;
    console.warn('GPU device lost, rebuilding:', info.message);
    /*dev*/ wl.lost++;
    await gpu();
    /*dev*/ wl.recovered++;
  }, () => progress('正在编译材质与光照','Preparing materials and lighting'),warm);
  if(quality && prog.meta.output==='direct')R.gpuSampleInterval=8;
  if(prog.meta.universe){
    world?.destroy();
    const [from,to]=prog.meta.rewind,mem=new Uint8Array(prog.mem.buffer,from,to-from);
    const bridge={
      save:()=>({state:mem.slice(),queue:structuredClone(queue),clock,acc}),
      validate(s){if(!(s?.state instanceof Uint8Array)||s.state.length!==mem.length||!Array.isArray(s.queue)||
        !Number.isFinite(s.clock)||!Number.isFinite(s.acc))throw Error('Invalid CPU snapshot');},
      restore(s,internal){/*viewinputs:start*/viewEpoch++;/*viewinputs:end*/mem.set(s.state);queue=structuredClone(s.queue);clock=s.clock;acc=internal?0:s.acc;last=performance.now();needsSize=true;},
      resetTime(){last=performance.now();}
    };
    world=await mountWorld(prog,R,canvas,bridge,!!quality);wl.world=world.api;
  }
  /*dev*/ wl.renderer = R;
  /*dev*/ wl.textures=R.textures;
}
function guard(f) {
  if (stopped) return false;
  try { f(); return true; } catch (e) {
    const s = prog.meta.sites[prog.i32[0] - 1]; stopped = s ? (s.path ? `${s.msg}\n${s.path}:${s.line}:${s.col}` : s.msg) : String(e.message ?? e); console.error('UnoriWorldLang trap: ' + stopped);
    $('trap').hidden = false; $('trapmsg').textContent = stopped; return false;
  }
}
const deliver = () => { for (const [f, ...a] of queue) guard(() => prog.X[f](...a)); queue = []; };
const tick = () => {/*viewinputs:start*/
  viewEpoch++;/*viewinputs:end*/
  if(world?.api.paused){deliver();drain();return;}
  /*story:start*/if(prog.story){
    if(!guard(()=>prog.story.advance(prog.meta.tick)))return;
  }else /*story:end*/prog.inputs?.advance(prog.meta.tick);
  deliver();
  if(guard(()=>prog.X.tick())){
    clock+=prog.meta.tick;
    if(world)guard(()=>world.tick());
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
/*viewinputs:end*/function frame(alpha,prepared=false) {
  if (stopped||world?.pending) return false;
  if(world){if(world.api.paused)alpha=0; /*viewinputs:start*/
    if(!prepared&&prog.meta.compute?.viewInputs){
      if(!evaluateView(alpha))return false;
      prepared=true;
    }
    /*viewinputs:end*/if(!guard(()=>world.before()))return false;}
  if (!prepared && !guard(() => prog.X.view(alpha, canvas.width, canvas.height))) return false;
  const morph=prog.sections.detail?.request();
  drain(true);
  let drawn;
  if(prog.meta.textures||(!manual&&(prog.meta.universe?.geometryBytes||prog.meta.layout.ray_colors)))guard(()=>{drawn=R?.frame(clock + alpha * prog.meta.tick,undefined,morph);});
  else drawn=R?.frame(clock + alpha * prog.meta.tick,undefined,morph);
  /*story:start*/prog.storyView?.frame();/*story:end*/
  world?.after();
  return !!drawn;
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
/*story:start*/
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
    primary=e.pointerId;multi=false;point(1,e);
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
addEventListener('blur',()=>{for(const e of contacts.values())endContact(e,true);});
/*story:end*/
addEventListener('pointermove',e=>{ /*story:start*/if(prog?.story)return moveContact(e);/*story:end*/ point(0,e); });
canvas.addEventListener('pointerdown',e=>{ /*story:start*/if(prog?.story)return beginContact(e);/*story:end*/ canvas.setPointerCapture(e.pointerId);point(1,e); });
addEventListener('pointerup',e=>{ /*story:start*/if(prog?.story)return endContact(e,false);/*story:end*/ point(2,e); });
addEventListener('pointercancel',e=>{ /*story:start*/if(prog?.story)return endContact(e,true);/*story:end*/ point(2,e); });
canvas.addEventListener('wheel', e => { e.preventDefault(); point(3, e, e.deltaY / 100); }, { passive: false }); canvas.addEventListener('contextmenu', e => e.preventDefault());
const key = down => e => {
  /*boundkeys:start*/if(down&&prog?.meta.presentation?.boundKeys?.includes(e.code)){
    if(e.ctrlKey||e.altKey||e.metaKey||e.defaultPrevented||
      e.target.closest?.('input,select,textarea,[contenteditable]')||
      (e.code==='Space'||e.code==='Enter')&&e.target.closest?.('button'))return;
    if(e.repeat){e.preventDefault();return;}
  }
  /*boundkeys:end*/if(world&&e.code===prog.meta.universe.pauseKey){
    e.preventDefault();if(down&&!e.repeat)world.api.pause(!world.api.paused);return;
  }
  if (stopped && down && e.code === 'Enter') return restart(); const s = prog?.meta.keys[e.code]; if (s === undefined) return; e.preventDefault(); queue.push(['key', s, down]); };
addEventListener('keydown', key(1)); addEventListener('keyup', key(0)); addEventListener('blur', () => { for (const s of Object.values(prog?.meta.keys ?? {})) queue.push(['key', s, 0]); }); $('restart').onclick = () => restart();
const restart = async () => { R?.destroy(); await boot(); await gpu(); };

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
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width; canvas.height = height;
    R?.redraw();
  }
  /*story:start*/prog?.story?.setAspect(width/height);/*story:end*/
  hud.setAttribute('viewBox', `0 0 ${720 * width / height} 720`);
}
addEventListener('resize', () => { if (running) needsSize = true; else size(); });
function start() { if (running) return; running = true; last = performance.now(); request = requestAnimationFrame(loop); }
// A tick stays synchronous unless a .wl readback was actually requested.
// Consume the result before the next simulation step or the next view.
async function settleTick(){
  const owner=world;
  try{await owner.pending;}catch(e){if(world===owner)guard(()=>{throw e;});}
  return owner===world&&!stopped;
}
async function loop(now) {
  if (!running) return;
  const t = performance.now();
  const dt = (now - last) / 1000; last = now; acc += Math.min(Math.max(dt, 0), 0.1); // a long stall slows the clock instead of spiralling
  const current=request;let wait=0;
  while (acc >= prog.meta.tick) {
    acc -= prog.meta.tick; tick();
    if(world?.pending){
      const before=performance.now();await settleTick();wait+=performance.now()-before;
      if(!running||request!==current)return;
      if(stopped)break;
    }
  }
  /*viewinputs:start*/let staged;
  /*viewinputs:end*//*liveframe:start*/if(!stopped&&world?.api.compute?.prepareFrame&&!world.api.paused&&R.alive){
    /*viewinputs:start*/if(prog.meta.compute?.viewInputs){
      if(needsSize||density!==devicePixelRatio)size();
      if(evaluateView(acc/prog.meta.tick))staged={owner:world,epoch:viewEpoch};
    }
    /*viewinputs:end*/const owner=world,before=performance.now();
    try{/*viewinputs:start*/if(!stopped)/*viewinputs:end*/await owner.api.compute.prepareFrame();}
    catch(e){if(owner===world)guard(()=>{throw e;});}
    wait+=performance.now()-before;
    if(!running||request!==current)return;
  }
  /*liveframe:end*//*viewinputs:start*/const viewed=staged&&staged.owner===world&&staged.epoch===viewEpoch&&
    !world.api.paused&&!needsSize&&density===devicePixelRatio;
  /*viewinputs:end*/if (needsSize || density !== devicePixelRatio) size();
  if (!stopped && (vectorOnly || R.alive)) {
    const drawn = frame(acc / prog.meta.tick/*viewinputs:start*/,viewed/*viewinputs:end*/);
    if (world?world.report(Math.max(0,performance.now()-t-wait),dt*1000,wait):quality?.update(dt * 1000, R.gpuTimes.at(-1), drawn)) needsSize = true;
  }
  /*dev*/ wl.cpu.push(performance.now() - t); wl.intervals.push(dt * 1000); if (wl.cpu.length > 4000) { wl.cpu.shift(); wl.intervals.shift(); }
  request = requestAnimationFrame(loop);
}
// Inspection hook for the test and benchmark tools. It can step, sample and read; it cannot change program logic.
const wl = window.wl = {
  ready: false,
  /*dev:start*/
  lost: 0, recovered: 0, cpu: [], intervals: [], get prog() { return prog; }, get renderScale() { return world?.scale??quality?.scale ?? 1; }, get trap() { return stopped; }, start, stop() { running = false; cancelAnimationFrame(request); }, step(n) {
    if(world?.pending)return settleTick().then(ok=>{if(ok)return wl.step(n);});
    for(let i=0;i<n;i++){
      tick();
      if(world?.pending)return settleTick().then(ok=>{if(ok)return wl.step(n-i-1);});
    }
  }, frame, push: (...e) => queue.push(e), restart,
  opts(o) { const p = prog.meta.layout.opts.addr >> 2; if ('px' in o) prog.f32[p] = o.px; if ('cull' in o) prog.f32[p + 1] = o.cull; if ('lod' in o) prog.f32[p + 2] = o.lod; R?.redraw(); },
  async pixels(alpha = 0) { if (!R) throw new Error('Vector scenes have no 3D pixels'); if(world?.pending)await settleTick();/*viewinputs:start*/if(prog.meta.compute?.viewInputs){
    if(world.api.paused)alpha=0;
    if(!evaluateView(alpha))return;
    world.before();
  }else{/*viewinputs:end*/world?.before();guard(() => prog.X.view(alpha, canvas.width, canvas.height));/*viewinputs:start*/}/*viewinputs:end*/ drain(true); await prog.sections.detail?.request(true); return R.readback(clock + alpha * prog.meta.tick); },
  state(n) { const s = prog.meta.state[n], A = /i32|bool/.test(s.type) ? prog.i32 : prog.f32, v = Array.from(A.subarray(s.addr >> 2, (s.addr >> 2) + s.words)); return v.length === 1 ? v[0] : v; },
  hash() { const [a, b] = prog.meta.stateRange; let h = 2166136261; for (let i = a >> 2; i < b >> 2; i++) h = Math.imul(h ^ prog.i32[i], 16777619); return (h >>> 0).toString(16); },
  stats() { const p = prog.meta.layout.stats.addr >> 2, s = Array.from(prog.i32.subarray(p, p + 20)), v = k => ({ instances: s[k * 4], triangles: s[k * 4 + 1], draws: s[k * 4 + 2], nodes: s[k * 4 + 3] }); const views = prog.meta.output==='direct'?[v(0)]:[0, 1, 2, 3].map(v); if (prog.meta.reflection) views.push(v(4)); return { views, triangles: views.reduce((a,x)=>a+x.triangles,0), draws: views.reduce((a,x)=>a+x.draws,0), dynamic: prog.i32[prog.meta.layout.n_dyn.addr >> 2], lodPx: prog.f32[(prog.meta.layout.opts.addr >> 2) + 3] }; },
  /*dev:end*/
};
load().catch(e => {
  bootFailed=true;
  if(typeof prewarm!=='undefined' && prewarm)prewarm.then(({dev})=>dev.destroy(),()=>{});
  console.error(e); $('boot').textContent = e.message; $('boot').className = 'err'; });
