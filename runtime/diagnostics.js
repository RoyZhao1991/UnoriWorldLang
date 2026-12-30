// Optional, local observations only. No extra GPU submits or readbacks.
// The timestamps are host wall time. Queue completion is not scan-out.
export function runtimeDiagnostics(clock=()=>performance.now()){
  const at=clock(),nav=globalThis.navigator;
  const browser={userAgent:nav?.userAgent??null,platform:nav?.userAgentData?.platform??nav?.platform??null,
    mobile:nav?.userAgentData?.mobile??null,maxTouchPoints:nav?.maxTouchPoints??null,
    logicalCores:nav?.hardwareConcurrency??null,deviceMemoryGiB:nav?.deviceMemory??null};
  const stages={},devices=[],failures=[],losses=[],recoveries=[],textures=new Map();
  let wasmBytes=null,startup=null,generationId=0;
  // A posted error must survive teardown. Never retain the original
  // cause object. Some drivers expose BigInt fields or circular details.
  function safe(value){
    if(value==null)return null;
    const seen=new WeakSet();
    try{return JSON.parse(JSON.stringify(value,(_,x)=>{
      if(typeof x==='bigint')return String(x);
      if(x&&typeof x==='object'){
        if(seen.has(x))return '[reference]';
        seen.add(x);
      }
      return x;
    }));}catch{return null;}
  }
  function error(e,depth=0){
    const row={name:e?.name??null,code:e?.code??null,message:String(e?.message??e),details:safe(e?.details)};
    if(e?.reason!==undefined)row.reason=String(e.reason);
    if(depth<2&&e?.cause!=null)row.cause=error(e.cause,depth+1);
    return row;
  }
  const history=(list,v,n=32)=>{if(list.length===n)list.shift();list.push(v);};
  const intervals=[],cpu=[],lifecycle=[];
  // Only label what the host actually observes. Neither an additional
  // queue fence nor a guessed time-to-interactive belongs in this trace.
  const interaction={readyAt:null,startupSubmitReturnedAt:null,startupQueueDoneAt:null,
    firstBatch:null,firstAccepted:null,afterBatchSubmitReturnedAt:null,afterBatchQueueDoneAt:null,
    firstPresentedAt:null,ttiMs:null};
  function activity(name,away,frozen,hidden,persisted){
    history(lifecycle,{at:clock(),name,away,frozen,hidden,persisted:persisted??null});
  }
  const marked=new WeakSet();
  function accepted(event,row){
    if(!event.isTrusted||interaction.firstAccepted)return;
    interaction.firstAccepted={kind:row[0],at:clock(),deliveryStartedAt:null,deliveredAt:null};
    marked.add(row);
  }
  function includes(rows){return interaction.firstAccepted&&rows.some(row=>marked.has(row));}
  function batch(kind,count,deliveryStartedAt,matched){
    if(matched)Object.assign(interaction.firstAccepted,{deliveryStartedAt,deliveredAt:clock(),
      generation:devices.at(-1)?.id??null});
    if(!interaction.firstBatch)interaction.firstBatch={kind,count,deliveryStartedAt,
      deliveredAt:clock(),generation:devices.at(-1)?.id??null};
  }
  function submitted(){
    const first=interaction.firstAccepted;
    if(first&&first.deliveredAt!==null&&first.generation===devices.at(-1)?.id)
      interaction.afterBatchSubmitReturnedAt??=clock();
  }
  const stats=a=>{
    const v=a.filter(Number.isFinite).sort((a,b)=>a-b);
    const n=v.length,p=q=>n?v[Math.ceil(q*n)-1]:null;
    return {n,mean:n?v.reduce((a,x)=>a+x,0)/n:null,p50:p(.5),p95:p(.95),p99:p(.99)};
  };
  function duration(name,start){stages[name]=clock()-start;}
  // Snapshot just the generation that reached the first frame. Settlements
  // of retired pipelines and later on-demand requests must not move these
  // milestones. All numbers use the host clock, including queue callbacks.
  function ready(mode){
    if(startup)return;
    stages.ready=clock();
    const device=devices.at(-1);
    const span=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b>=a?b-a:null;
    function windowFor(async){
      if(!device)return null;
      const {pipelines,counts}=device;
      const total=Object.values(counts).reduce((n,c)=>n+(async?c.async:c.requests-c.async),0);
      const calls=pipelines.filter(p=>p.async===async);
      if(!total)return null;
      const complete=calls.length===total;
      if(!complete)return {requests:total,complete};
      const first=calls[0].start,last=calls.at(-1).start;
      let pending=0,failed=0,end=first,firstReturn=null;
      for(const p of calls){
        if(p.ms==null)pending++;
        else{
          const time=p.start+p.ms;
          if(firstReturn===null||time<firstReturn)firstReturn=time;
          end=Math.max(end,time);
        }
        if(p.error)failed++;
      }
      const settled=pending?null:end;
      return {requests:total,complete,pending,failed,first,last,firstReturn,settled,
        returnSpreadMs:span(firstReturn,settled),
        elapsedMs:span(first,settled),issueMs:span(first,last),tailMs:span(last,settled)};
    }
    const {firstDraw,firstSubmit,firstComplete}=stages;
    interaction.readyAt=stages.ready;
    if(mode==='gpu'){
      interaction.startupSubmitReturnedAt=firstSubmit??null;
      interaction.startupQueueDoneAt=firstComplete??null;
    }
    const async=windowFor(true),sync=windowFor(false);
    startup={mode,generation:device?.id??null,async,sync,fromHostMs:span(at,stages.ready),
      asyncToDrawMs:span(async?.settled,firstDraw),drawMs:span(firstDraw,firstSubmit),
      queueWaitMs:mode==='gpu'?span(firstSubmit,firstComplete):null,
      completeToReadyMs:span(firstComplete,stages.ready)};
  }
  function track(id,phase,ms,bytes/*scenes:start*/,scope/*scenes:end*/){
    /*scenes:start*/if(scope){
      const key=scope.visit+'/'+id;
      if(!textures.has(key)){
        if(textures.size>=4096){droppedTextures++;return;}
        textures.set(key,{id,...scope});
      }
      id=key;
    }
    /*scenes:end*/let item=textures.get(id);
    if(!item)textures.set(id,item={id});
    const v=item[phase]??={calls:0,bytes:0,ms:0};
    v.calls++;v.bytes+=bytes;/*scenes:start*/if(ms===null)v.ms=null;else /*scenes:end*/v.ms+=ms;
  }
  // One generation per successful device open. Records never contain live
  // GPU objects. Releasing the old renderer also releases its weak maps.
  /*scenes:start*/let visitId=0,droppedTextures=0;
  // A visit is tied to a concrete program lease, not a global current scene.
  // Candidate work can overlap foreground draws and finish after cancellation.
  function visit(scene){
    const scope={scene,visit:++visitId};
    return {clock,...scope,
      attach(generation){scope.generation=generation;},
      reused(id,bytes){track(id,'reuse',null,bytes,scope);},
      decoded(id,ms,bytes){track(id,'decode',ms,bytes,scope);},
      texture(id,phase,start,bytes){track(id,phase,clock()-start,bytes,scope);}};
  }
  function shared(capabilities){
    const bank={serial:0};
    const unassigned=connect(capabilities,{materials:[]},{scene:null,visit:null},bank);
    return {unassigned,bind(owner,meta){
      owner.attach(bank.generation.id);
      return connect(capabilities,meta,{scene:owner.scene,visit:owner.visit},bank);
    }};
  }
  /*scenes:end*/function connect(capabilities,meta/*scenes:start*/,scope,bank/*scenes:end*/){
    const generation=/*scenes:start*/bank?.generation??/*scenes:end*/{id:++generationId,capabilities:capabilities??null,modules:[],pipelines:[],counts:{},caches:{},dropped:0,
      rejectedTimestamps:0,discontinuities:[]};
    /*scenes:start*/if(!bank?.generation)/*scenes:end*/history(devices,generation,4);
    const ids=/*scenes:start*/bank?.ids??/*scenes:end*/new WeakMap(),entries=new Map();
    /*scenes:start*/const tag=scope?{generation:generation.id,...scope}:null;
    let caches;
    if(bank){
      bank.generation=generation;bank.ids=ids;
      if(scope.visit!==null){
        caches={};
        history(generation.visits??=[],{...tag,caches},64);
      }
    }
    /*scenes:end*/for(const [id,m] of meta.materials.entries())for(const [role,key] of Object.entries(m.entry??{})){
      if(typeof key!=='string')continue;
      const refs=entries.get(key)??[];
      refs.push({id,name:m.name??null,role});
      entries.set(key,refs);
    }
    const save=(rows,value)=>{
      if(rows.length<4096)rows.push(value);
      else generation.dropped++;
    };
    const count=generation.counts;
    let serial=0;
    return {clock,
      /*mirrors:start*/mirrorGroup(entry,group){
        entries.set(entry,group.map(id=>({id,role:'mf',name:meta.materials[id].name??null,
          source:meta.materials[id].entry.mf})));
      },
      /*mirrors:end*/
      /*scenes:start*/reusable(kind,hit){
        const key='published_'+kind;
        for(const target of [generation.caches,caches])if(target){
          const group=target[key]??={lookups:0,hits:0};
          group.lookups++;if(hit)group.hits++;
          group.rate=group.hits/group.lookups;
        }
      },/*scenes:end*/
      cache(category){
        // Both renderer caches use one has() per request. A get() that
        // retrieves a freshly inserted pipeline does not count as a hit.
        return new class extends Map{
          has(key){
            const hit=super.has(key);
            const s=generation.caches[category]??={lookups:0,hits:0};
            s.lookups++;if(hit)s.hits++;
            s.rate=s.hits/s.lookups;
            /*scenes:start*/if(caches){
              const local=caches[category]??={lookups:0,hits:0};
              local.lookups++;if(hit)local.hits++;
              local.rate=local.hits/local.lookups;
            }
            /*scenes:end*/return hit;
          }
        }();
      },
      discontinuity(pair,now){
        generation.rejectedTimestamps++;
        history(generation.discontinuities,{/*scenes:start*/...tag,/*scenes:end*/begin:String(pair[0]),end:String(pair[1]),now});
      },
      module(source,start,handle,prior,exception){
        const id=/*scenes:start*/bank?++bank.serial:/*scenes:end*/++serial,row={/*scenes:start*/...tag,/*scenes:end*/id,origin:ids.get(prior)?.origin??id,label:source.label??null,
          chars:source.code.length,createMs:clock()-start};
        if(handle)ids.set(handle,row);
        if(exception)row.error=error(exception);
        save(generation.modules,row);
      },
      validated(module,start,result,exception){
        const row=ids.get(module);
        if(!row)return;
        row.infoMs=clock()-start;
        if(exception)row.error=error(exception);
        if(result)row.messages=Array.from(result.messages,({type,message,lineNum,linePos,offset,length})=>
          ({type,message,lineNum,linePos,offset,length}));
      },
      pipeline(d,kind,async){
        const start=clock();
        const stage=s=>s&&({module:ids.get(s.module)?.id??null,entry:s.entryPoint??null});
        const vertex=stage(d.vertex),fragment=stage(d.fragment),compute=stage(d.compute);
        const refs=entries.get((fragment??vertex)?.entry);
        const role=refs?.[0]?.role;
        const pass=compute?'compute':role==='sh'?'shadow':role==='mf'?'mirror':role==='fs'?'surface':kind;
        const item={/*scenes:start*/...tag,/*scenes:end*/pass,async,vertex,fragment,compute,label:d.label??null,materials:refs??[],start};
        const agg=count[pass]??={requests:0,async:0,failures:0,settled:0,totalMs:0};
        agg.requests++;if(async)agg.async++;
        save(generation.pipelines,item);
        return exception=>{
          item.ms=clock()-start;agg.settled++;agg.totalMs+=item.ms;
          if(exception){agg.failures++;item.error=error(exception);history(failures,item);}
        };
      }
    };
  }
  function report(prog,r,world/*scenes:start*/,api/*scenes:end*/){
    const perf=globalThis.performance;
    const document=perf?.getEntriesByType?.('navigation')?.[0];
    const network=entry=>({bytes:entry.encodedBodySize??null,decoded:entry.decodedBodySize??null,
      transfer:entry.transferSize??null,fetchMs:entry.responseEnd-entry.fetchStart});
    const resources=(perf?.getEntriesByType?.('resource')??[]).filter(e=>e.initiatorType==='fetch').map(network);
    const frames=stats(intervals),gpu=stats(r?.gpuTimes??[]);
    const geometry=r?.geometry,targets=r?.targetBytes??0;
    const maps=Object.values(r?.textures?.stats??{}).reduce((s,t)=>s+(t.bytes??0),0);
    const wasm=prog?.mem?.buffer.byteLength??0,host=geometry?.hostBytes??0,mesh=geometry?.capacity??0;
    const metrics=world?.metrics?.();
    const memory={wasm,geometryHost:host,geometryDevice:mesh,targets,maps,world:metrics?.bytes??null,
      cpuTrackedBytes:wasm+host,gpuTrackedBytes:metrics?.gpuKnownBytes??targets+maps+mesh,
      jsHeapBytes:perf?.memory?.usedJSHeapSize??null,driverBytes:null};
    /*mirrors:start*/if(r?.mirrorSelectorBytes){
      memory.mirrorSelectors=r.mirrorSelectorBytes;
      if(metrics?.gpuKnownBytes==null)memory.gpuTrackedBytes+=memory.mirrorSelectors;
    }
    /*mirrors:end*/
    const viewport={width:globalThis.innerWidth??null,height:globalThis.innerHeight??null,
      density:globalThis.devicePixelRatio??null,orientation:globalThis.screen?.orientation?.type??null,
      hidden:globalThis.document?.hidden??null};
    const data={schema:1,browser,viewport,interaction,lifecycle,hardware:r?.info??null,document:document?network(document):null,resources,
      timingsMs:stages,startup,hostStart:at,wasmBytes,memory,devices,programs:r?.programs?.report()??null,
      /*demand:start*/...r?.surfaceStats&&{surfaces:{...r.surfaceStats}},
      /*demand:end*/textures:[...textures.values()],details:prog?.sections.detail?.stats??null,
      flow:{intervalMs:frames,fps:frames.mean?1000/frames.mean:null,cpuMs:stats(cpu),gpuMs:gpu},
      losses,recoveries,failures,uncaptured:r?.errors??[]};
    /*scenes:start*/if(api){
      // The visible renderer and this device pool overlap. Never sum
      // their accounting, and never infer hardware memory or hit rates.
      const {current,staging,stagingWasm,waiting,waitingFor,changes,rejected,superseded,
        lastError,pages,preload,device}=api.report();
      memory.stagingWasm=stagingWasm??null;
      memory.linkedWasm=stagingWasm==null?null:wasm+stagingWasm;
      data.scenes={current,staging,waiting,waitingFor,changes,rejected,superseded,
        lastError:safe(lastError),pages:pages??null,preload:preload??null};
      data.scenes.visit=typeof prog?.diagnostics?.visit==='number'?prog.diagnostics.visit:null;
      data.scenes.droppedTextures=droppedTextures;
      if(device){
        const {programs:summary,...pool}=device;
        memory.scenePool=pool;
        data.programs=summary??data.programs;
      }else memory.scenePool=null;
    }
    /*scenes:end*/// Do not let a consumer mutate or retain a live generation.
    return JSON.parse(JSON.stringify(data));
  }
  return {clock,stages,connect,report,duration,ready,batch,submitted,activity,accepted,includes,/*scenes:start*/shared,visit,/*scenes:end*/
    programBytes(bytes){wasmBytes=bytes;},
    decoded(id,ms,bytes){track(id,'decode',ms,bytes);},
    texture(id,phase,start,bytes){track(id,phase,clock()-start,bytes);},
    frame(dt,elapsed){if(dt>0){history(intervals,dt,2048);history(cpu,elapsed,2048);}},
    fail(e,context){
      const row=error(e);
      if(context)Object.assign(row,{time:clock(),context});
      history(failures,row);
    },
    recovery(s){history(recoveries,{time:clock(),...s},4);},
    lost(i){history(losses,{time:clock(),reason:i.reason??null,message:i.message??''});}};
}
