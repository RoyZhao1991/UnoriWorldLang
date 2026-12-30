// Optional integration layer. One simulation clock controls Wasm, kernels and clouds.
export function worldBudget(target=16.67,limitMB=512){
  const levels=[1,.92,.82,.70,.58,.47],shares={scene:.46,cloud:.27,compute:.17,post:.10};
  let level=0,pressure=0,spare=0,settle=0,average=0;
  function status(){
    return {level,scale:levels[level],density:[1,.88,.70,.51,.35,.20][level],lod:[1,1.1,1.22,1.45,1.8,2.25][level],
      milliseconds:Object.fromEntries(Object.entries(shares).map(([k,v])=>[k,target*v])),average};
  }
  function update({interval,cpu,gpu,bytes,load}){
    if(!Number.isFinite(interval)||interval<=0||interval>300)return false;
    if(load){
      const total=Object.keys(shares).reduce((v,k)=>v+Math.max(0,load[k]||0),0);
      if(total>0)for(const k of Object.keys(shares))shares[k]=.9*shares[k]+.1*(.06+.76*Math.max(0,load[k]||0)/total);
    }
    const cost=Math.max(cpu||0,gpu||0,interval*.81);
    average=average ? .88*average+.12*cost:cost;
    const over=average>target*1.05||bytes>limitMB*1048576;
    if(settle>0){settle-=interval;return false;}
    pressure=over?pressure+interval:Math.max(0,pressure-interval);
    spare=!over&&average<target*.87?spare+interval:0;
    if(pressure>300&&level<levels.length-1)level++;
    else if(spare>2100&&level>0)level--;
    else return false;
    settle=500;spare=pressure=0;return true;
  }
  function save(){return {level,pressure,spare,settle,average,shares:{...shares}};}
  function validate(v){
    const finite=x=>Number.isFinite(x)&&x>=0;
    if(!v||!Number.isInteger(v.level)||!levels[v.level]||
      ![v.pressure,v.spare,v.average].every(finite)||!Number.isFinite(v.settle)||
      !Object.keys(shares).every(k=>finite(v.shares?.[k]))||
      Math.abs(Object.keys(shares).reduce((n,k)=>n+v.shares[k],0)-1)>1e-6)
      throw Error('Invalid budget snapshot');
  }
  function restore(v){
    validate(v);({level,pressure,spare,settle,average}=v);
    for(const k of Object.keys(shares))shares[k]=v.shares[k];
  }
  return {update,status,save,validate,restore};
}

export async function mountWorld(prog,R,canvas,bridge,adaptive,prior) {
  const {buildIdentity}=prog;
  if(buildIdentity!==undefined&&(typeof buildIdentity!=='string'||!buildIdentity))
    throw TypeError('Invalid world build identity');
  if(prog.story&&prog.story.buildIdentity!==buildIdentity)throw Error('Incompatible story build');
  const m=prog.meta, config=m.universe, step=m.tick, origin=m.cloud?.positions;
  const schema=JSON.stringify([m.title,m.tick,m.rewind,m.cloud,m.compute,m.universe,m.cinema,/*portlayout:start*/prog.inputs?.layout??/*portlayout:end*/m.ports,m.checkpoint,m.observe]);
  if(prior&&(prior.memory!==prog.mem||prior.buildIdentity!==buildIdentity||prior.schema!==schema))
    throw Error('Device handoff belongs to another world');
  const lineage=createLineage(config.records),spatial=createSpatial();
  /*framemath:start*/const pair=!m.separateFrame&&m.frameReuse&&m.cells?.some(c=>m.compute.jobs.some(j=>j.target===c.name))&&
    m.frameReuse.length===m.compute.jobs.length&&!m.observe&&!m.cloud&&!m.cinema&&!m.scenes&&
    !m.compute.readbacks?.length&&!m.patches&&!m.rigs&&!m.residency&&!m.fields&&
    !m.compute.live&&!m.compute.viewInputs&&!m.textures&&!m.presentation&&config.adaptive===false?{}:null;
  /*framemath:end*/const compute=m.compute?await createCompute(R.device,m.compute,prog.i32,!!m.observe/*jobclocks:start*/,m.clockFree/*jobclocks:end*//*framemath:start*/,m.frameReuse/*framemath:end*//*jobranges:start*/,m.frameRanges,prog.mem/*jobranges:end*//*framemath:start*/,pair/*framemath:end*/):null;
  R.compute=compute;/*framemath:start*/R.takeFrame=pair?.take;R.commitFrame=pair?.commit;/*framemath:end*/
  const {field,dims,fieldOrigin,fieldExtent,fieldGain,...cloudConfig}=m.cloud??{};
  const cloud=m.cloud?createCloud(R.device,prior?.cloud??cloudConfig):null;
  if(cloud)R.clouds.push(cloud);
  const controls=new AbortController(),budget=worldBudget(m.budget.frame_ms,config.budgetMB);
  let pending=null,checkpoint=null,recovery=null,pendingStage=null,exportsPending=0;
  let paused=false,track=null,refreshing=false,request=0,panel=null;
  const opt=prog.meta.layout.opts.addr/4,base=prior?.base??prog.f32[opt];
  const history=[],measure={ticks:0,frames:0,cpu:0,interval:0,gpu:null};
  let previousField,computeCPU=0,cloudCPU=0;
  // Retain CPU metadata and the last completed checkpoint by reference.
  // No GPU work or implicit time rewind is permitted during handoff.
  function handoff(reset=[]){
    const cinema=R.cinema?.save();
    return {memory:prog.mem,buildIdentity,schema,checkpoint,ticks:measure.ticks,reset,base,cinema,
      temporal:!!((cinema?.patch.taa||cinema?.patch.shutter)&&(R.cinema.stats.history||R.cinema.stats.restoredHistory)),
      budget:budget.save(),lineage:cloud?null:lineage.snapshot(),cloud:cloud?.settings(),
      selected:cloud?.stats.selected,cloudSteps:cloud?.stats.steps,pendingStage,exportsPending};
  }
  if(prior){
    checkpoint=prior.checkpoint;
    budget.restore(prior.budget);
    if(prior.cinema)R.cinema.load(prior.cinema);
    // A regenerated particle may reuse the ID of an unrelated older
    // generation. Never reattach an old selection to that new particle.
    if(prior.lineage)lineage.restore(prior.lineage);
    const buffers=m.compute?.buffers??[],jobs=m.compute?.jobs??[];
    const cpu=[],immutable=[],derived=[],independent=[],feedback=[],manual=[];
    const start=(m.compute?.readbacks??[]).filter(r=>r.rate==='start');
    const targets=start.map(r=>({source:r.source,addr:r.addr,words:r.words,
      name:Array.isArray(m.state)?undefined:Object.keys(m.state??{}).find(k=>m.state[k].addr===r.addr)}));
    for(const b of buffers){
      if(b.immutable){
        (m.compute.live?.some(t=>t.name===b.name)?derived:immutable).push(b.name);
        continue;
      }
      if(!b.source){
        independent.push(b.name);
        if(jobs.some(j=>j.target===b.name&&j.reads.includes(b.name)))feedback.push(b.name);
        if(jobs.some(j=>j.target===b.name&&j.rate==='manual'))manual.push(b.name);
        continue;
      }
      const changed=start.some(r=>r.addr<b.addr+b.count*b.width*4&&b.addr<r.addr+r.words*4);
      cpu.push({name:b.name,source:b.source,refreshAfterStart:changed});
    }
    const reset=prior.reset.slice();
    if(prior.temporal)reset.push('temporal-history');
    if(independent.length)reset.push('gpu-storage');
    if(jobs.length)reset.push('dispatch-counters');
    if(cloud){
      reset.push('particles','selection','particle-links');
      if(prior.cloud.trail>0)reset.push('trail');
    }
    if(targets.length)reset.push('start-readbacks');
    if(prior.pendingStage||prior.exportsPending)reset.push('in-flight');
    recovery={partial:!!reset.length,reset,clock:'retained',checkpoint:checkpoint?'available':'none',
      previousTicks:prior.ticks,newTicks:0,cpu,immutable,derived,independent,feedback,manual,start:targets,pending:prior.pendingStage,
      cinema:prior.cinema?{controls:'retained',historyLost:prior.temporal}:null,
      snapshotsInterrupted:prior.exportsPending,
      cloud:cloud?{settings:'retained',previousSteps:prior.cloudSteps,previousSelection:prior.selected}:null};
    prior=null;
  }
  function sync(){
    if(origin)cloud.bindPositions(compute.buffer(origin,true));
    if(m.cloud?.colors)cloud.bindColors(compute.buffer(m.cloud.colors,true));
    if(m.cloud)cloud.bindChannels(compute);
    if(field&&previousField!==compute.buffer(field,true)){
      previousField=compute.buffer(field,true);
      cloud.bindField(previousField,{dims,origin:fieldOrigin,extent:fieldExtent,gain:fieldGain});
    }
  }
  sync();
  // Texture slots stay fixed for the lifetime of this renderer, while their
  // byte counts change as images are resized or released. Reuse the report
  // row and copy it only for callers requesting a metrics snapshot.
  const textureSlots=Object.values(R.textures?.stats??{}),usage={};
  function gpuBytes(){
    usage.geometry=R.geometry?.capacity??0;
    usage.patches=(R.patches?.residentBytes??0)+(R.patches?.indexBytes??0);
    usage.textures=0;
    for(const slot of textureSlots)usage.textures+=slot.bytes;
    // R.targetBytes already counts cinema render targets.
    usage.targets=R.targetBytes??0;
    usage.cinema=R.cinema?.stats?.bytes??0;
    usage.cloud=cloud?.stats.bytes??0;
    usage.storage=compute?.stats.bytes??0;/*stampbytes:start*/
    usage.clock=compute?.stats.clockBytes??0;/*stampbytes:end*/
    usage.timing=compute?.stats.timingBytes??0;/*fieldstats:start*/
    // The raster, secondary material and vertex stages share one snapshot.
    if(R.fieldBytes)usage.fields=R.fieldBytes;/*fieldstats:end*/
    return usage.geometry+usage.patches+usage.textures+usage.targets+
      usage.cinema+usage.cloud+usage.storage+usage.timing/*stampbytes:start*/+usage.clock/*stampbytes:end*//*fieldstats:start*/+(usage.fields??0)/*fieldstats:end*/;
  }
  function metrics(){
    const gpuKnownBytes=gpuBytes(),bytes={...usage};
    const ordered=history.slice().sort((a,b)=>a-b);
    return {...measure,paused,wasmBytes:prog.mem.buffer.byteLength,jsHeapBytes:performance.memory?.usedJSHeapSize??null,
      geometryHostBytes:R.geometry?.hostBytes??0,detailPending:prog.sections.detail?.stats.pending??0,
      adapter:{...R.info},gpuKnownBytes,bytes,historySamples:history.length,p95:ordered[Math.max(0,Math.ceil(ordered.length*.95)-1)]??null,
      budget:budget.status(),cloud:cloud?{...cloud.stats}:null,compute:compute?{...compute.stats}:null};
  }
  const scene=()=>prog.story?.chapter?.id??'main';
  function identify(hit){
    if(!hit)return null;
    const v={scene:scene(),kind:'particle',key:hit.id,generation:hit.generation};
    let id=lineage.resolve(v)??lineage.resolve({...v,scene:'main'})??lineage.resolve({...v,kind:'instance'});
    if(!id&&config.pointSource){
      const key=JSON.stringify([config.pointSource,hit.id,hit.generation]);
      const view={...v,scene:'main'};
      id=lineage.add({id:key,label:config.pointSource+' / '+hit.id,source:config.pointSource,value:hit.data,views:[view]});
    }
    return {...hit,record:id,origins:id?lineage.origins(id):[]};
  }
  function show(hit){
    if(!panel)return;
    if(!hit||hit.inFrame===false){panel.hidden=true;return;}
    const rect=canvas.getBoundingClientRect(),x=hit.x/canvas.width*rect.width,y=hit.y/canvas.height*rect.height;
    const row=hit.record&&lineage.get(hit.record);
    panel.hidden=false;
    panel.style.left=Math.max(4,Math.min(innerWidth-230,rect.left+x+12))+'px';
    panel.style.top=Math.max(4,Math.min(innerHeight-110,rect.top+y+12))+'px';
    panel.textContent=(row?.label??hit.record??'#'+hit.id)+'  ·  '+hit.generation+'\n'+
      (row?hit.origins.map(r=>r.source+' / '+r.id).slice(0,3).join('\n'):'['+hit.position.map(n=>n.toFixed(2)).join(', ')+']');
  }
  function select(hit){
    track=hit?{id:hit.id,generation:hit.generation}:null;
    if(lineage.focused!==null)lineage.select(lineage.focused,false);
    const chosen=identify(hit);
    lineage.focus(chosen?.record??null);
    if(chosen?.record)lineage.select(chosen.record);
    cloud?.select(hit?.id??null,hit?.generation);show(chosen);R.redraw();return chosen;
  }
  async function pick(x,y,options){
    if(!cloud)throw Error('No active cloud');
    const n=++request,hit=await cloud.pick(x,y,options);
    return n===request?select(hit):null;
  }
  if(config.inspect&&cloud){
    panel=document.createElement('output');
    panel.style.cssText='position:fixed;z-index:100;pointer-events:none;white-space:pre-line;font:13px/1.5 system-ui;padding:9px 12px;color:#fff;background:#061827eb;border:1px solid #64cee0;border-radius:8px;max-width:205px';
    panel.hidden=true;document.body.append(panel);
    canvas.addEventListener('click',e=>{
      const r=canvas.getBoundingClientRect();
      pick((e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height).catch(console.error);
    },{signal:controls.signal});
  }
  function pause(value=true){paused=!!value;bridge.resetTime();return paused;}
  function tick(){
    if(paused)return;
    const ctl=m.checkpoint;
    const saving=ctl&&prog.i32[ctl.save>>2];
    if(ctl&&prog.i32[ctl.load>>2]){
      if(saving)throw Error('Conflicting checkpoint and restore requests');
      if(!checkpoint)throw Error('No checkpoint has been saved');
      restore(checkpoint,true);
      return;
    }
    if(saving)prog.i32[ctl.save>>2]=0;
    const start=performance.now();
    compute?.upload();
    const result=compute?.tick(step);
    sync();
    const mid=performance.now();computeCPU+=mid-start;
    cloud?.step(step);cloudCPU+=performance.now()-mid;measure.ticks++;
    if(saving||result){
      pendingStage=saving?(result?'readback+checkpoint':'checkpoint'):'readback';
      const save=()=>capture().then(s=>{if(!controls.signal.aborted)checkpoint=s;});
      const work=saving?(result?result.then(save):save()):result;
      pending=work.finally(()=>{pending=null;pendingStage=null;});
    }
  }
  function before(/*framemath:start*/drawing/*framemath:end*/){
    const start=performance.now();
    compute?.upload();if(!paused/*viewinputs:start*/||m.compute?.viewInputs/*viewinputs:end*/)compute?.frame(step/*framemath:start*/,drawing&&pair/*framemath:end*/);
    sync();computeCPU+=performance.now()-start;
  }
  function after(){
    measure.frames++;
    if(track&&panel&&!refreshing&&measure.frames%4===0){
      refreshing=true;
      const old=track;
      cloud.track(old.id).then(hit=>{
        if(track!==old)return;
        if(!hit||hit.generation!==old.generation)select(null);
        else show(identify(hit));
      }).catch(console.error).finally(()=>{refreshing=false;});
    }
  }
  function report(cpu,interval,wait=0){
    measure.cpu=cpu;measure.interval=interval;measure.gpu=R.gpuTimes.at(-1)??null;
    history.push(interval);if(history.length>240)history.shift();
    // Time charged here is CPU work including command encoding. The GPU
    // duration below is a separate aggregate, not a per-pass measurement.
    const post=R.postCPU??0;
    const load={compute:computeCPU,cloud:cloudCPU,scene:Math.max(0,cpu-computeCPU-cloudCPU-post),post};
    measure.cpuByStage=load;computeCPU=cloudCPU=0;
    if(paused||(!m.observe&&(!adaptive||!config.adaptive)))return false;
    const bytes=gpuBytes();
    if(m.observe){
      const mb=1048576,h=performance.memory?.usedJSHeapSize,b=budget.status();
      prog.f32.set([interval,cpu,measure.gpu??-1,load.compute,load.cloud,post,
        prog.mem.buffer.byteLength/mb,h==null?-1:h/mb,bytes/mb,
        (compute?.stats.bytes??0)/mb,(cloud?.stats.bytes??0)/mb,
        b.scale,b.density,b.level,wait,cloud?.stats.contactOverflow??-1,
        compute?.stats.tickGpuMs??-1,compute?.stats.frameGpuMs??-1,
        (R.geometry?.active??0)/mb,usage.geometry/mb,(R.geometry?.hostBytes??0)/mb,
        prog.sections.detail?.stats.pending??0,usage.textures/mb,usage.patches/mb],m.observe>>2);
    }
    if(!adaptive||!config.adaptive||!budget.update({cpu,interval,gpu:measure.gpu,bytes,load}))return false;
    const b=budget.status();
    prog.f32[opt]=base*b.lod;
    cloud?.configure({density:b.density*(m.cloud.density??1)});
    R.redraw();return true;
  }
  const snapshot=()=>capture(true);
  const inactive=()=>Object.assign(Error('Inactive world'),{code:'E_GPU_NOT_READY'});
  // Component snapshots share the retirement barrier. Retain their raw
  // collectors for a single atomic whole-world capture without nested races.
  function protect(part,name){
    if(!part?.snapshot)return;
    const read=part.snapshot.bind(part);
    part.snapshot=()=>capture(true,name,read);
    return read;
  }
  const saveCompute=protect(compute,'compute'),saveCloud=protect(cloud,'cloud'),saveCinema=protect(R.cinema,'cinema');
  async function capture(external=false,stage=external?'snapshot':'checkpoint',read){
    const signal=controls.signal;
    const interrupted=()=>({ok:false,code:'E_GPU_NOT_READY',message:'Snapshot interrupted by device replacement',
      details:{stage}});
    if(signal.aborted){if(external)throw inactive();return interrupted();}
    let cancel;
    const stopped=new Promise(ok=>{cancel=()=>ok();signal.addEventListener('abort',cancel,{once:true});});
    if(external)exportsPending++;
    try{
      const saved=await Promise.race([read?read():collect(external),stopped]);
      return signal.aborted?interrupted():saved;
    }catch(e){if(signal.aborted)return interrupted();throw e;}
    finally{if(external)exportsPending--;signal.removeEventListener('abort',cancel);}
  }
  async function collect(external){
    if(external&&pending)await pending;
    if(controls.signal.aborted)return;
    const slot=checkpoint;
    const saved={schema,budget:budget.save(),lod:prog.f32[opt],story:prog.story?.capture(),paused,track,clock:bridge.save(),ports:prog.inputs?.save(),lineage:lineage.snapshot(),ticks:measure.ticks};
    if(buildIdentity!==undefined){
      saved.buildIdentity=buildIdentity;
      saved.clock={...saved.clock,buildIdentity};
    }
    [saved.compute,saved.cloud,saved.cinema]=await Promise.all([saveCompute?.(),saveCloud?.(),saveCinema?.()]);
    if(external&&slot&&!controls.signal.aborted)saved.checkpoint=structuredClone(slot);
    return saved;
  }
  function validateCinema(saved){
    // A compatible cinema snapshot always includes controls, even when
    // TAA and shutter are off. A scene without cinema has no such payload.
    if(R.cinema)R.cinema.validate(saved.cinema);
    else if(saved.cinema!=null)throw Error('Unexpected cinema checkpoint');
  }
  // Equal public ports and memory lengths can hide different private states.
  // Check the whole build and each embedded CPU image before any writes.
  function compatible(s){
    return s&&s.schema===schema&&s.buildIdentity===buildIdentity&&s.clock?.buildIdentity===buildIdentity;
  }
  function restore(s,internal=false){
    if(controls.signal.aborted)throw inactive();
    if(pending)throw Error('Wait for the current GPU tick before restoring');
    if(!compatible(s))throw Error('Snapshot belongs to another world or scene entry');
    if(s.checkpoint&&(!compatible(s.checkpoint)||s.checkpoint.checkpoint))throw Error('Invalid saved checkpoint');
    for(const slot of [s,s.checkpoint])if(slot){
      if(!!slot.story!==!!prog.story)throw Error('Incompatible snapshot');
      if(slot.story)prog.story.validateSnapshot(slot.story);
      bridge.validate(slot.clock);
    }
    budget.validate(s.budget);
    if(!Number.isFinite(s.lod))throw Error('Invalid detail threshold');
    compute?.validate(s.compute);
    validateCinema(s);
    if(s.checkpoint)validateCinema(s.checkpoint);
    const checked=createLineage();checked.restore(s.lineage);
    cloud?.restore(s.cloud);compute?.restore(s.compute);sync();
    if(s.story)prog.story.load(s.story);else if(s.ports)prog.inputs.restore(s.ports);
    bridge.restore(s.clock,internal);lineage.restore(s.lineage);
    if(!internal)checkpoint=s.checkpoint?structuredClone(s.checkpoint):null;
    budget.restore(s.budget);prog.f32[opt]=s.lod;
    track=s.track;request++;measure.ticks=s.ticks;paused=s.paused;
    show(null);R.cinema?.load(s.cinema);R.redraw();
  }
  const api=Object.freeze({lineage,spatial,compute,cloud,cinema:R.cinema,pick,identify,pause,resume:()=>pause(false),
    get paused(){return paused;},get recovery(){return structuredClone(recovery);},snapshot,restore:s=>restore(s),metrics});
  return {api,tick,before,after,report,handoff,get pending(){return pending;},get scale(){return budget.status().scale;},
    destroy(){controls.abort();checkpoint=null;request++;track=null;panel?.remove();compute?.destroy();cloud?.destroy();}};
}
