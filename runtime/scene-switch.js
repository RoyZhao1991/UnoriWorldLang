// Loader transaction. Program identity comes from the linked build. All
// selection is driven by one scalar output sampled at simulation boundaries.
import {openDevice} from './device.js';
import {ownDevice} from './scene-device.js';
import {checkedAllocation} from './scene-pool.js';
/*scenepreload:start*/
import {createScenePreload} from './scene-preload.js';
/*scenepreload:end*/

export function createSceneSwitch(root,host/*scenestream:start*/,readPage/*scenestream:end*/){
  const {select,rows,plan}=root.meta.scenes,mod=root.mod,post=root.files.post,build=root.buildIdentity;
  const diagnostics=root.diagnostics;
  /*scenecarry:start*/const shape=root.meta.sceneCarry;
  let fields;
  function bindCarry(p,packet){
    if(!shape)return;
    const {sceneCarry:c,ports,state,rewind:[lo,hi]}=p.meta;
    if(c?.fields?.length!==shape.fields.length||c.words!==shape.words||c.addr!==hi||
       !Number.isSafeInteger(hi)||hi%4||hi<lo||hi/4+c.words>p.i32.length)
      throw Error('Invalid scene transfer layout');
    const byName=new Map(ports.map(port=>[port.name,port]));
    let at=1;
    const views=shape.fields.map(({name,type,words},i)=>{
      const field=c.fields[i],port=byName.get(name),s=state[port?.key];
      if(field?.name!==name||field.type!==type||field.words!==words||
         port?.mode!=='output'||s?.type!==type||s.words!==words||!Number.isSafeInteger(s.addr)||
         s.addr%4||s.addr<lo||s.addr+4*words>hi)
        throw Error('Invalid scene output '+name);
      at+=words;
      return p.i32.subarray(s.addr/4,s.addr/4+words);
    });
    if(at!==c.words)throw Error('Invalid scene transfer size');
    if(packet)p.i32.set(packet,c.addr/4);
    return views;
  }
  function take(){
    if(!fields)return;
    // Capture the selecting step. The visible world may continue to tick
    // while pages, modules and the hidden candidate are being prepared.
    const packet=new Int32Array(shape.words);
    let at=packet[0]=1;
    for(const field of fields){packet.set(field,at);at+=field.length;}
    return packet;
  }
  /*scenecarry:end*/let current=0,epoch=0,staged=null,wanted=null,work=null,device,active,closed=false,blocked=null;
  let changes=0,rejected=0,superseded=0,lastError=null,port,previous=-1;
  const keys=new Set();
  /*scenestream:start*/const pages={requests:0,received:0,downloadMs:0,totalMs:0,ready:0,aborted:0,failed:0};/*scenestream:end*/
  async function compile(row,signal){
    if(!row.id)return mod;
    const bytes=/*scenestream:start*/readPage?await readPage(row,signal,pages):
      /*scenestream:end*/WebAssembly.Module.customSections(mod,'world.scene.'+row.id)[0];
    signal.throwIfAborted();
    if(bytes?.byteLength!==row.bytes)throw Error('Missing linked scene '+row.id);
    return WebAssembly.compile(bytes);
  }
  /*scenepreload:start*/
  const preload=root.meta.scenes.preload&&createScenePreload(root.meta.scenes.preload,rows,compile);
  let hint;
  /*scenepreload:end*/
  let resizeWait=null;
  function retire(){resizeWait=null;cancel();active=null;}
  function key(e,down){
    if(!down)return keys.delete(e.code);
    if(!e.repeat)keys.add(e.code);
    return keys.has(e.code);
  }
  function blur(){
    const held=[...keys];keys.clear();
    return held;
  }
  // Retain only the module. Re-entering the root also starts from fresh memory.
  root=null;
  function bind(p){
    const out=p.meta.ports.find(x=>x.name===select&&x.mode==='output'),cell=p.meta.state[out?.key];
    if(cell?.type!=='i32'||cell.words!==1||p.i32[cell.addr>>2]!==-1)
      throw Error('Expected fresh output '+select+':i32=-1');
    return p.i32.subarray(cell.addr>>2,(cell.addr>>2)+1);
  }
  function reject(id,error){
    rejected++;
    lastError={from:current,to:id,code:error?.code??'SCENE',message:String(error?.message??error),
      ...(error?.details?{details:error.details}:{})};
    diagnostics?.fail(error,{stage:'scene',from:current,to:id});
    console.warn('Scene unchanged',lastError);
  }
  function cancel(){
    /*scenepreload:start*/preload?.clear();wanted?.controller.abort();/*scenepreload:end*/
    epoch++;wanted=null;
    staged?.controller.abort();
    staged?.stop.resolve(false);
  }
  function reset(p){
    cancel();blur();
    port=bind(p);previous=-1;/*scenecarry:start*/
    fields=bindCarry(p);/*scenecarry:end*/
    /*scenepreload:start*/hint=preload?.bind(p);/*scenepreload:end*/
  }
  function restore(){cancel();previous=port[0];}
  function lease(owner,slot,surface,program,compile,signal){
    return owner.renderer(surface,program,program.files,info=>{
      // Invalidate staged work once, regardless of loss broadcast order.
      if(slot!==active||device!==owner||closed)return;
      retire();device=null;
      return slot.lost(info);
    },compile,signal,/*scenecheck:start*/slot.inspect?'check':/*scenecheck:end*/slot!==active/*scenemaps:start*/,rows[slot.entry].images/*scenemaps:end*/,(error,stage='allocation')=>{
      // A staged failure must not stop its predecessor. Ownership can
      // change between creating the renderer and discovering the error.
      if(slot===active&&device===owner&&!closed)host.fault(error,current,stage);
    });
  }
  async function renderer(surface,p,files,lost,compile,warm,signal){
    if(closed)throw Error('Scene group closed');
    const slot=active={lost/*scenemaps:start*/,entry:current/*scenemaps:end*/};
    if(!device){
      const opened=await (warm??openDevice(plan.limits,{...p.deviceRequest,requiredFeatures:plan.requiredFeatures}));
      if(closed||active!==slot||signal.aborted){opened.dev.destroy();throw signal.reason??Error('Scene group closed');}
      try{device=ownDevice(opened,plan,diagnostics?.shared(opened.capabilities));}
      catch(e){if(e.code!=='IN_USE')opened.dev.destroy();throw e;}
      // A device can also be lost between the release and reacquisition
      // of a canvas during an explicit restart, with no live lease to notify.
      const owner=device;
      owner.lost.then(()=>{if(!closed&&device===owner){retire();device=null;}});
    }
    if(diagnostics)p.diagnostics=diagnostics.visit(current);
    return lease(device,slot,surface,p,compile,signal);
  }
  async function prepare(tx){
    const {id,owner,stop}=tx,row=rows[id];
    const valid=()=>tx.epoch===epoch&&device===owner&&!closed;
    let renderer,world,p;
    try{
      // Do not transiently reserve a third scene while the previous one retires.
      await Promise.race([owner.settled(),stop.promise]);
      if(!valid())return;
      const signal=tx.controller.signal;
      /*scenepreload:start*/const cached=tx.prepared&&await Promise.race([tx.prepared,stop.promise]);
      if(!valid())return;
      /*scenepreload:end*/const compiled=/*scenepreload:start*/cached??/*scenepreload:end*/await Promise.race([compile(row,signal),stop.promise]);
      if(!valid())return;
      p=host.decode(compiled,post/*maskmotion:start*/,id/*maskmotion:end*/);
      if(diagnostics)p.diagnostics=diagnostics.visit(id);
      // Identical child bytecode can occupy several distinct slots. Only
      // snapshots from this package and this entry may restore its state.
      // Keep the root identity and standalone module bytes unchanged.
      if(id&&!build)throw Error('Missing scene package identity');
      p.buildIdentity=id?JSON.stringify(['scene',build,id,row.build]):build;
      /*scenecarry:start*/let nextFields;
      /*scenecarry:end*/// Instantiation or native font decoding may outlive this request.
      // Only the private program is initialized. A newer selection must
      // be able to proceed without waiting for the detached candidate.
      await Promise.race([host.init(p/*scenecarry:start*/,q=>{nextFields=bindCarry(q,tx.packet);}/*scenecarry:end*/),stop.promise]);
      if(!valid())return;
      if(diagnostics)tx.wasmBytes=p.mem.buffer.byteLength;
      const bound=bind(p);
      /*scenepreload:start*/const nextHint=preload?.bind(p);/*scenepreload:end*/
      if(!valid())return;
      const old=host.surface(),w=old.width,h=old.height,canvas=old.cloneNode(false);
      canvas.width=w;canvas.height=h;
      const slot={lost:active.lost/*scenecheck:start*/,inspect:tx.inspect/*scenecheck:end*//*scenemaps:start*/,entry:id/*scenemaps:end*/};
      const before=owner.report().errorCount;
      renderer=await lease(owner,slot,canvas,p,undefined,tx.controller.signal);
      if(!valid())return;
      world=await host.mount(p,renderer,canvas);
      if(!valid())return;
      world.before();p.X.view(0,w,h);
      const draw=checkedAllocation(renderer.device,()=>renderer.frame(0));
      if(draw.failure)throw draw.failure;
      if(!draw.value)throw Error('Candidate did not submit a first frame');
      /*inspecthdr:start*/if(p.inspectRadiance)performance.mark('wl-staged-'+id);/*inspecthdr:end*/
      world.after();
      const completed=Promise.all([draw.done,renderer.device.queue.onSubmittedWorkDone(),owner.validateFrame(canvas)]);
      const result=await Promise.race([completed,stop.promise]);
      if(!valid())return;
      const [drawError,,commitResources]=result;
      if(drawError)throw drawError;
      // Inputs that arrived before commit still belong to the visible
      // scene. Let its normal tick deliver them before checking staleness.
      while(host.busy()&&valid()){
        tx.boundary=Promise.withResolvers();
        await Promise.race([tx.boundary.promise,stop.promise]);
      }
      if(!valid())return;
      if(!renderer.alive||renderer.errors.length||owner.report().errorCount!==before)
        throw Error('Device rejected the first frame');
      if(old!==host.surface()||w!==old.width||h!==old.height)
        throw Error('Viewport changed during scene setup');
      /*scenecheck:start*/if(tx.inspect){tx.verified=true;return;}/*scenecheck:end*/
      // Publish has no await. It keeps the previous world intact until the
      // display swap, then returns its owners for retirement.
      const oldScene=host.publish(p,world,renderer,canvas);
      /*inspecthdr:start*/if(p.inspectRadiance)performance.mark('wl-published-'+id);/*inspecthdr:end*/
      commitResources();
      world=renderer=null;
      active=slot;port=bound;previous=-1;current=id;changes++;blocked=null;blur();/*scenecarry:start*/
      fields=nextFields;/*scenecarry:end*/
      /*scenepreload:start*/hint=nextHint;/*scenepreload:end*/
      oldScene.world.destroy();oldScene.renderer.destroy();
      host.show();
    }catch(e){
      if(!valid())return;
      const site=p?.meta.sites[p.i32?.[0]-1];
      if(site)reject(id,{code:'SCENE_TRAP',message:site.msg,details:site});
      else reject(id,e);
    }
    finally{world?.destroy();renderer?.destroy();}
  }
  async function pump(){
    while(wanted){
      staged=wanted;wanted=null;
      await prepare(staged);
      staged=null;
    }
    work=null;
  }
  function wake(){staged?.boundary?.resolve();}
  function transaction(id){
    return {owner:device,id,epoch,stop:Promise.withResolvers(),controller:new AbortController()/*scenecarry:start*/,packet:take()/*scenecarry:end*/};
  }
  /*scenecheck:start*/
  // The publishing tool uses the normal resource, load, and first-draw
  // path. Check one child at a time, without publishing or retaining it.
  async function check(id){
    if(!Number.isInteger(id)||id<=0||!rows[id])throw RangeError('Invalid scene index '+id);
    if(work||closed||current||!device||host.busy())throw Error('Scene group is not idle at the root');
    const tx=wanted=transaction(id),before=rejected;
    tx.inspect=true;
    work=pump();
    await settled();
    if(!tx.verified||epoch!==tx.epoch||device!==tx.owner){
      const why=rejected===before?'interrupted':lastError.code+' '+lastError.message;
      throw Error('Scene '+id+' ('+(rows[id].file??rows[id].title)+'): '+why);
    }
    return true;
  }
  /*scenecheck:end*/
  function observe(){
    wake();
    const id=port[0];
    /*scenepreload:start*/
    if(hint&&id===-1&&!staged&&!wanted&&!closed&&device&&id===previous)
      preload.observe(hint[0],current);
    /*scenepreload:end*/
    if(closed||!device||id===previous)return;
    previous=id;
    if(staged||wanted)superseded++;
    /*scenepreload:start*/const warm=preload?.take(id);/*scenepreload:end*/
    cancel();
    // Holding a request never repeats it. Clearing the output, including
    // a language-level restart, withdraws unfinished work and rearms it.
    if(id===-1||id===current)return;
    if(!rows[id])return reject(id,Object.assign(RangeError('Invalid scene index '+id),{code:'SCENE_INDEX'}));
    wanted=transaction(id);
    /*scenepreload:start*/if(warm){wanted.controller=warm.controller;wanted.prepared=warm.task;}/*scenepreload:end*/
    work??=pump();
  }
  async function settled(){while(work)await work;await device?.settled();}
  async function close(){
    if(closed)return;
    closed=true;retire();await settled();await device?.close();
  }
  function frame(renderer,time,morph,ready){
    try{
      const submitted=renderer.frame(time,undefined,morph);
      blocked=null;
      return submitted;
    }catch(e){
      // The visible world has priority. A bounded refusal left its
      // allocation intact, so release speculative work and retry on the
      // next view. A real device or renderer failure follows normal recovery.
      if(!ready)throw e;
      if(!renderer.alive){host.fault(e,current,'frame');return false;}
      if(!['BUDGET','WORLD_BUDGET','GEOMETRY_LIMIT','DIMENSIONS','BUFFER_LIMIT'].includes(e.code))throw e;
      const id=staged?.id??current;
      if(staged)cancel();
      const key=id+':'+e.code;
      if(blocked!==key)reject(id,e);
      blocked=key;
      return false;
    }
  }
  // A hidden renderer and resources waiting on the queue can temporarily
  // block a resize. Arm once per drain, never poll an impossible extent on
  // every frame. Re-read CSS and DPR even if the active canvas changed.
  function afterRelease(){
    if(resizeWait)return;
    const pending=resizeWait={device};
    settled().then(()=>{
      if(resizeWait!==pending)return;
      resizeWait=null;
      if(!closed&&active&&device===pending.device)host.requestSize();
    }).catch(e=>{
      if(resizeWait===pending)resizeWait=null;
      if(!closed&&active&&device===pending.device)host.fault(e,current,'viewport');
    });
  }
  function viewport(renderer,w,h){
    try{
      const report=renderer.viewport(w,h);
      if(!report.fits){
        if(!report.overBufferLimit&&(work||report.retiring>=report.shortfall))afterRelease();
        else resizeWait=null;
        reject(current,{code:report.refusal,message:'Viewport budget exceeded',details:report});
        return false;
      }
      resizeWait=null;
      return true;
    }catch(e){resizeWait=null;reject(current,e);return false;}
  }
  const api=Object.freeze({settled,report:()=>({select,entries:rows.map(({id,file,title})=>({id,file,title})),/*scenecarry:start*/
    ...(shape?{carry:structuredClone(shape.fields)}:{}),/*scenecarry:end*/
    ...(diagnostics?{stagingWasm:!staged||staged.id===current?0:staged.wasmBytes??null}:{}),
    current,staging:staged?.id??null,waiting:wanted?.id??null,changes,rejected,superseded,
    /*scenestream:start*/...(readPage?{pages:{...pages}}:{}),/*scenestream:end*/
    /*scenepreload:start*/...(preload?{preload:preload.report()}:{}),/*scenepreload:end*/
    waitingFor:staged?.boundary?host.busy():null,
    lastError:structuredClone(lastError),device:device?.report()})});
  return {api,validate:surface=>device.validateFrame(surface),/*scenecheck:start*/check,/*scenecheck:end*/renderer,observe,reset,restore,cancel,retire,close,viewport,key,wake,blur,frame};
}
