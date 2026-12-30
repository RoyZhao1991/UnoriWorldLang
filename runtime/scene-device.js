// An explicit owner for one newly opened GPUDevice. Nothing is keyed by page,
// adapter name, canvas id or work title. Only the owner can retire the device.
import {openDevice} from './device.js';
import {gpuPrograms} from './programs.js';
import {scenePipelines} from './scene-pipelines.js';
import {createRenderer,rasterPlan} from './render.js';
import {checkedAllocation,scenePool} from './scene-pool.js';
import {scenePlan,unsupportedScene,worldCap,alignment,size} from './scene-plan.js';
const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
function supported(dev,prog){
  const m=prog.meta;
  // An untracked allocator may own additional private state. Refuse that
  // combination before touching the canvas. The dedicated path stays intact.
  const unsupported=unsupportedScene(m);
  if(prog.sections?.detail)unsupported.push('streaming detail');
  if(unsupported.length)fail('UNTRACKED','Use dedicated renderer for '+unsupported.join(', '));
  for(const key of prog.deviceRequest?.requiredFeatures??[])
    if(!dev.features.has(key))fail('FEATURE','Missing device feature '+key);
  for(const [key,target] of Object.entries(m.requiredLimits??{})){
    const actual=dev.limits[key];
    if(!Number.isSafeInteger(target)||target<=0||!Number.isFinite(actual)||
      (alignment(key)?actual>target:actual<target))fail('LIMIT','Device limit '+key);
  }
}

const bpp=new Map([
  ['r8unorm',1],['rg8unorm',2],['r16float',2],['rg16float',4],['r32float',4],['rgba16float',8],
  ['depth32float',4],['rg11b10ufloat',4],['rgba8unorm',4],['bgra8unorm',4],['rgba8unorm-srgb',4]
]);
export function textureCost(d){
  const unit=bpp.get(d.format);
  if(!unit)fail('UNTRACKED','Unknown texture format '+d.format);
  let [w,h,z=1]=d.size,n=0;
  const mips=size(d.mipLevelCount??1),count=size(d.sampleCount??1);
  size(w);size(h);size(z);
  if(mips>1+Math.floor(Math.log2(Math.max(w,h,d.dimension==='3d'?z:1))))throw RangeError('Invalid mip chain');
  for(let i=0;i<mips;i++){
    n+=w*h*z*count*unit;
    w=Math.max(1,Math.floor(w/2));h=Math.max(1,Math.floor(h/2));
    if(d.dimension==='3d')z=Math.max(1,Math.floor(z/2));
  }
  return size(n);
}

// Account private textures, buffers, and timestamp payload before allocation.
// GPU handles themselves are real objects. No device wrapper or prototype edits.
function privateResources(dev,scope,onFailure/*scenemaps:start*/,images/*scenemaps:end*/){
  const tickets=new Map(),refusals=new WeakSet();
  const entries=new Map(),checks=new Set(),cancel=Promise.withResolvers();
  const roles=new WeakMap(),scratch=new Map();
  function attachmentKey(item){
    // The role separates simultaneously bound targets of the same format.
    return JSON.stringify([item.role,item.desc]);
  }
  let closed=false,firstFailure,committed=false;
  function allocate(n,kind,d){
    if(closed)fail('CLOSED','Scene released');
    if(kind==='createBuffer'&&n>dev.limits.maxBufferSize)
      refuse('Buffer exceeds device limit','BUFFER_LIMIT',{required:n,limit:dev.limits.maxBufferSize});
    if(kind==='createTexture'){
      const [w,h,z=1]=d.size;
      if(d.dimension==='3d'){
        const limit=dev.limits.maxTextureDimension3D;
        if(![w,h,z].every(n=>n<=limit))
          refuse('Volume exceeds device limit','DIMENSIONS',{w,h,depth:z,limit});
      }else{
        dimensions(w,h);
        if(z>dev.limits.maxTextureArrayLayers)
          refuse('Too many texture layers','DIMENSIONS',{layers:z,limit:dev.limits.maxTextureArrayLayers});
      }
    }
    const candidate=roles.get(d),role=candidate?.role;
    if(candidate?.borrow){
      const alias=scope.attachment(role,n);
      if(alias){
        const value=alias.attachment;
        scratch.set(value,alias);
        return value;
      }
    }
    const ticket=tickets.get(d),held=ticket??scope.reserveLocal(n);
    if(ticket){scope.useTicket(ticket);tickets.delete(d);}
    const {value,failure,done}=checkedAllocation(dev,()=>dev[kind](d));
    if(failure){value?.destroy();held.release();throw failure;}
    entries.set(value,held);
    const check=done.then(error=>{
      checks.delete(check);
      if(closed)return;
      if(!error){
        if(role&&entries.get(value)===held&&scope.publishAttachment(held,role,value)){
          entries.delete(value);scratch.set(value,held);
        }
        return;
      }
      firstFailure??=error;
      if(committed)onFailure(error);
    });
    checks.add(check);
    return value;
  }
  function drop(list){
    if(closed)return;
    const held=[];
    for(const x of list){
      if(!x)continue;
      const tile=scratch.get(x);
      if(tile){scratch.delete(x);held.push(tile);continue;}
      const h=entries.get(x);
      if(!h)fail('FOREIGN','Unknown private GPU resource');
      x.destroy();entries.delete(x);held.push(h);
    }
    if(held.length)scope.retire(held);
  }
  function refuse(message,code,details){
    const error=Object.assign(RangeError(message),{code,details});
    refusals.add(error);scope.refuse();throw error;
  }
  function geometryTooLarge(required,limit){
    refuse('Visible geometry exceeds its limit','GEOMETRY_LIMIT',{required,limit,shortfall:required-limit});
  }
  function dimensions(w,h){
    const limit=dev.limits.maxTextureDimension2D;
    if(![w,h].every(n=>Number.isSafeInteger(n)&&n>=1&&n<=limit))
      refuse('Invalid viewport','DIMENSIONS',{w,h,limit});
  }
  function costs(items){
    return items.map(({role,desc,buffer,row,bytes,late})=>desc?
      {role,format:desc.format,width:desc.size[0],height:desc.size[1],layers:desc.size[2]??1,
        levels:desc.mipLevelCount??1,samples:desc.sampleCount??1,usage:desc.usage,
        deferred:!!late,bytes:textureCost(desc)}:
      {role,row,rowBytes:bytes,bytes:size(buffer.size)});
  }
  // A quote requires space for both old and new issued attachments until
  // the queue completes. Only idle resources and unissued tickets are liquid.
  function forecast(current,next,aux=[],geometry=null,enforce=false,contingent=0){
    const capacity=scope.capacity(),changed=current!==next;
    const attachments=costs(next.items),readback=costs(aux);
    const sum=rows=>rows.reduce((n,r)=>n+r.bytes,0);
    const viewport=sum(attachments),late=sum(attachments.filter(a=>a.deferred));
    const unissued=changed?[...tickets.keys()].reduce((n,d)=>n+textureCost(d),0):0;
    const previous=changed&&current?sum(costs(current.items)):0;
    const required=(changed?viewport:0)+sum(readback)+(geometry?.size??0);
    const deviceAvailable=capacity.limit-capacity.charged+capacity.reclaimable+unissued;
    const worldAvailable=capacity.worldLimit===null?null:capacity.worldLimit-capacity.worldCharged+unissued;
    let shared=0;
    if(changed&&required+contingent>deviceAvailable)for(const [i,item] of next.items.entries()){
      if(item.scratch&&scope.hasAttachment(attachmentKey(item),attachments[i].bytes))
        shared+=attachments[i].bytes;
    }
    // The physical plane is charged once per device but in full to
    // every world using it, including an explicitly budgeted world.
    const available=Math.min(deviceAvailable+shared,worldAvailable??Infinity);
    const shortfall=Math.max(0,required-available);
    const bufferLimit=dev.limits.maxBufferSize;
    const overBufferLimit=readback.some(x=>x.row&&x.bytes>bufferLimit);
    const result={...capacity,w:next.w,h:next.h,changed,attachments,viewport,late,previous,
      unissued,readback,geometry:geometry?.size??0,geometryBasis:current?'current-visibility':'before-view',
      bufferLimit,overBufferLimit,
      deviceAvailable,worldAvailable,shared,deviceRequired:required-shared,required,available,shortfall,fits:!shortfall&&!overBufferLimit};
    if(!result.fits){
      result.refusal=overBufferLimit?'BUFFER_LIMIT':available<deviceAvailable+shared?'WORLD_BUDGET':'BUDGET';
      if(enforce)refuse(overBufferLimit?'Readback exceeds maxBufferSize':
        'Viewport budget unavailable, short '+shortfall+' bytes',result.refusal,result);
    }
    if(contingent)result.contingent=contingent;
    return result;
  }
  function replaceTickets(next,shared){
    for(const h of tickets.values())scope.useTicket(h,true);
    tickets.clear();
    for(const item of next.items){
      const {desc,late}=item;
      if(late)tickets.set(desc,scope.reserveLocal(textureCost(desc),true));
      else if(item.scratch)roles.set(desc,{role:attachmentKey(item),borrow:shared>0});
    }
  }
  /*scenemaps:start*/
  // Reserve every newly visible allocation before touching a texture.
  // A failed budget check leaves the old bindings and mip jobs intact.
  // Never hold device error scopes across an await or another renderer.
  let privateReady,firstView;
  function imageKey(id,desc){
    const group=images?.[id];
    return Number.isSafeInteger(group)&&group>=0?group+':'+JSON.stringify(desc):null;
  }
  function unissued(bank){
    if(!bank)return 0;
    const seen=new Set();
    let total=0;
    for(const {id,desc} of bank.unissuedImages()){
      const n=textureCost(desc),key=imageKey(id,desc);
      if(key){
        if(seen.has(key)||scope.hasImage(key,n))continue;
        seen.add(key);
      }
      total+=n;
    }
    return total;
  }
  function populate(requests,install,recycle){
    let replacements;
    if(closed)fail('CLOSED','Scene released');
    const acquired=[],seen=new Map();
    let plan;
    try{
      plan=requests.map(({id,desc})=>{
        dimensions(...desc.size);
        const n=textureCost(desc),key=imageKey(id,desc);
        if(key&&seen.has(key))return {item:seen.get(key),reuse:true};
        const held=key&&scope.image(key,n);
        const item={key,desc,held:held||scope.reserveLocal(n,true),texture:held?.image};
        acquired.push(item);
        if(key)seen.set(key,item);
        return {item,reuse:!!held};
      });
      // All visible image tickets are now charged, including shared
      // world debits. Reject before issuing a doomed decode or upload.
      if(firstView)forecast(null,firstView,[],null,true);
    }catch(error){
      for(const item of acquired){
        if(item.texture)item.held.release();
        else scope.useTicket(item.held,true);
      }
      // No command was issued in this preflight. Keep an active lease
      // drawable after a refusal. Allocation and upload errors below are
      // deliberately fatal to the affected lease.
      if(error.code!=='BUDGET'&&error.code!=='WORLD_BUDGET')throw error;
      // A private image can be overwritten in queue order if all previous
      // uses were submitted and no pass in this view can still sample it.
      // Never change an alias, a shared key, or an unvalidated texture.
      if(privateReady&&requests.every(r=>images?.[r.id]==null))
        replacements=recycle?.(t=>entries.has(t)&&privateReady.has(t));
      if(!replacements){refusals.add(error);throw error;}
      acquired.length=0;
      plan=replacements.map(old=>{
        privateReady.delete(old.texture);
        return {item:{texture:old.texture},old,reuse:false};
      });
    }
    const fresh=acquired.filter(x=>!x.texture);
    const result=checkedAllocation(dev,()=>{
      for(const item of fresh){
        scope.useTicket(item.held);
        item.texture=dev.createTexture(item.desc);
        entries.set(item.texture,item.held);
      }
      install(plan);
    });
    if(result.failure)throw result.failure;
    const check=result.done.then(error=>{
      checks.delete(check);
      if(closed)return;
      if(error){
        firstFailure??=error;
        if(committed)onFailure(error);
        return;
      }
      for(const {key,texture,held} of fresh){
        if(!key)(privateReady??=new WeakSet()).add(texture);
        else if(scope.publishImage(held,key,texture))entries.delete(texture);
      }
      if(replacements)for(const {item} of plan)privateReady.add(item.texture);
    });
    checks.add(check);
  }
  /*scenemaps:end*/
  return {
    /*scenemaps:start*/populate,get closed(){return closed;},
    preview(layout){firstView=layout;},unissued,/*scenemaps:end*/
    createTexture:d=>allocate(textureCost(d),'createTexture',d),
    createBuffer:d=>allocate(size(d.size),'createBuffer',d),
    createQuerySet:d=>allocate(size(d.count)*8,'createQuerySet',d),
    drop,geometryTooLarge,dimensions,forecast,replaceTickets,isRefusal:e=>refusals.has(e),
    // Gate initial publication only. On resize, asynchronous failures
    // terminate the affected lease. Normal frames do not wait for a fence.
    async ready(){
      if(checks.size)await Promise.race([Promise.all(checks),cancel.promise]);
      if(firstFailure)throw firstFailure;
      committed=true;
    },
    close(lost){
      if(closed)return;
      closed=true;cancel.resolve();
      if(!lost)for(const x of entries.keys())x.destroy();
      tickets.clear();entries.clear();scratch.clear();scope.close();
    }
  };
}

// Internal entry for the loader, also accepts a controlled device in CPU tests.
// Contract: the opening result has exactly one owner and is never externally
// destroyed except for an intentional loss test.
// A lower bound, deliberately excluding shared depth and ancillary passes.
// Count only native main-module requests guaranteed by the draw plan.
function needsRotation(meta,entry,limit){
  const plan=entry.raster=rasterPlan(meta);
  let requests=0;
  for(const i of plan.needed){
    const m=meta.materials[i];
    if(m.surfaceOf!=null||!plan.main(m,i))continue;
    requests+=1+Number(!!plan.mirror(m))+Number(!!m.entry.identity);
    if(requests>limit)return true;
  }
  return false;
}
export function ownDevice(opened,plan,observer){
  const {dev}=opened,bank=scenePool(dev,plan.limit,plan.hostLimit);
  // Refuse adoption of a device already in use by another owner or renderer.
  // Consult the existing weak program cache. Do not retain another registry.
  if(gpuPrograms.devices?.has(dev))fail('IN_USE','Device already in use');
  const programs=gpuPrograms(dev,observer?{trace:observer.unassigned,scoped:true}:undefined),scenes=new Map(),memories=new Set(),errors=[];
  // On unrestricted devices rebuilding ordinary descriptors is cheaper
  // than recording a second set of cache keys. Use the existing module
  // budget and reachable stages, independent of scene names and dimensions.
  const limit=programs.report().limit;
  const pipelines=scenePipelines(dev);
  const live=()=>{if(state!=='open')fail('CLOSED','Device owner '+state);};
  let state='open',closing,broadcasts=0,failures=0,errorCount=0;
  function record(message){
    errorCount++;
    if(errors.length===16)errors.shift();
    errors.push(String(message));
  }
  const error=e=>record(e.error?.message??'Uncaptured device error');
  dev.addEventListener('uncapturederror',error);
  const lost=dev.lost.then(info=>{
    if(state==='closed')return info;
    state='lost';bank.invalidate();pipelines.close();programs.close();
    dev.removeEventListener('uncapturederror',error);
    const pending=[...scenes.values()];
    // Invalidate all current leases before user callbacks can re-enter.
    for(const entry of pending)entry.release(true);
    for(const entry of pending){
      broadcasts++;
      try{Promise.resolve(entry.onLost?.(info)).catch(e=>record(e.message));}
      catch(e){record(e.message);}
    }
    return info;
  });
  function close(){
    if(closing)return closing;
    if(state==='lost')return Promise.resolve();
    if(scenes.size)fail('IN_USE','Release all scenes first');
    state='closing';
    return closing=(async()=>{
      try{
        await bank.settled();
        if(state==='lost')return;
        bank.trim();
      }finally{
        if(state!=='lost'){
          state='closed';dev.removeEventListener('uncapturederror',error);
          bank.invalidate('closed');pipelines.close();programs.close();dev.destroy();
        }
      }
    })();
  }
  async function renderer(canvas,prog,files,onLost,onCompile,signal,staged=false/*scenemaps:start*/,images/*scenemaps:end*/,onFailure){
    live();supported(dev,prog);
    signal?.throwIfAborted();
    if(scenes.has(canvas))fail('IN_USE','Canvas already leased');
    const memory=prog.mem;
    if(!memory?.buffer)fail('INSTANCE','Expected an instantiated world');
    if(memories.has(memory))fail('IN_USE','World memory already leased');
    // Only fatal errors belong here. A budget refusal can be retried.
    function recordFailure(e){
      if(!active)return;
      failures++;
      const message=e?.message??String(e);
      record(message);entry.errors?.push(message);
    }
    const scope=bank.scene(worldCap(prog.meta)),alloc=privateResources(dev,scope,e=>{
      recordFailure(e);
      entry.release();onFailure?.(e);
    }/*scenemaps:start*/,images/*scenemaps:end*/);
    let active=true,pending;
    const entry={onLost,onFailure,alloc,staged,recordFailure,commit:scope.commit,get active(){return active;},release(lost=false){
      if(!active)return;
      active=false;scenes.delete(canvas);memories.delete(memory);
      pending?.resolve(null);
      entry.layouts?.release();
      entry.stop?.();
      try{if(entry.ctx)entry.ctx.unconfigure();}
      catch(e){record(e.message);}
      alloc.close(lost);
    }};
    // While the successor waits for its fence the visible world can
    // upload new geometry and bind new images. Only use this estimate
    // to prefer sharing. Never issue or refuse work based on it.
    if(staged)entry.contingent=()=>{
      let total=0;
      for(const other of scenes.values())if(other!==entry&&other.demand)total+=other.demand();
      return total;
    };
    const trace=observer?.bind(prog.diagnostics,prog.meta);
    if(trace)entry.programs=programs.scoped(trace);
    if(staged===true&&limit!==null&&needsRotation(prog.meta,entry,limit)){
      entry.layouts=pipelines.attach(entry.programs??programs,trace?.reusable);
      entry.programs=entry.layouts.programs;
      entry.commit=()=>{scope.commit();entry.layouts.commit();};
    }
    const abort=()=>entry.release();
    scenes.set(canvas,entry);memories.add(memory);
    signal?.addEventListener('abort',abort,{once:true});
    try{
      const {meta,sections}=prog;
      const tasks=[sections.dfg?scope.dfg(sections.dfg):null];
      if(meta.output!=='direct')for(const data of [sections.light,sections.transfer]){
        if(data)tasks.push(scope.volume(meta.lightGrid,data));
      }
      pending=Promise.withResolvers();
      const results=await Promise.race([Promise.allSettled(tasks),pending.promise]);
      if(!results||!active)fail('CLOSED','Released during upload');
      const failed=results.find(x=>x.status==='rejected');
      if(failed)throw failed.reason;
      live();
      const [dfg,...indirect]=results;
      entry.dfg=dfg.value?.view;
      entry.indirect=indirect.map(x=>x.value.view);
      // An interrupted pipeline compilation need not settle before loss
      // reaches the caller. Its eventual rejection stays observed.
      const r=await Promise.race([
        createRenderer(canvas,prog,files,onLost,onCompile,{...opened,lease:entry}),
        pending.promise
      ]);
      pending=null;
      live();
      if(!r)fail('CLOSED','Released during setup');
      entry.errors=r.errors;
      await alloc.ready();
      live();
      if(!active)fail('CLOSED','Released before initialization');
      if(!staged)scope.commit();
      return r;
    }catch(e){if(!signal?.aborted)failures++;entry.release();throw e;}
    finally{signal?.removeEventListener('abort',abort);}
  }
  // First-view geometry and deferred attachments have their own scopes.
  // Completion of the queue or outer frame scope cannot validate them.
  async function validateFrame(surface){
    const entry=scenes.get(surface);
    if(!entry)fail('CLOSED','Missing frame owner');
    await entry.alloc.ready();
    if(!entry.active)fail('CLOSED','Released before publication');
    // An unpublished candidate cannot seed the idle cache. The caller
    // commits only after a successful synchronous canvas exchange.
    return entry.commit;
  }
  return Object.freeze({renderer,close,lost,validateFrame,
    report:()=>({...bank.report(),state,broadcasts,failures,errorCount,errors:[...errors],
      limit:plan.limit,requested:plan.requested,envelope:plan.envelope,availableVRAM:null,
      hostLimit:plan.hostLimit,automatic:{...plan.automatic},programs:programs.report(),compilation:pipelines.report()}),
    trim:()=>{live();bank.trim();pipelines.trim();},settled:bank.settled});
}
/*scenecompile:start*/export async function openSceneDevice(programs,options){
  const plan=scenePlan(programs,options);
  const opened=await openDevice(plan.limits,{requiredFeatures:plan.requiredFeatures});
  try{return ownDevice(opened,plan);}
  catch(e){if(e.code!=='IN_USE')opened.dev.destroy();throw e;}
}/*scenecompile:end*/
