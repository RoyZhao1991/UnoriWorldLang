// One optional, replaceable child module. No canvas, Wasm instance, GPU
// lease, author callbacks or input is created on a speculative path.
export function createScenePreload(name,rows,compile){
  let slot=null,busy=false,previous=-1,lastError=null;
  const stats={started:0,compiled:0,hits:0,joined:0,discarded:0,aborted:0,failed:0,skipped:0};
  function bind(p){
    const out=p.meta.ports.find(x=>x.name===name&&x.mode==='output');
    if(!out)return;
    const cell=p.meta.state[out.key];
    if(cell?.type!=='i32'||cell.words!==1)throw Error('Invalid scene preload output '+name);
    return p.i32.subarray(cell.addr>>2,(cell.addr>>2)+1);
  }
  function clear(){
    previous=-1;
    if(!slot)return;
    if(!slot.task)stats.skipped++;
    else if(slot.ready)stats.discarded++;
    else{stats.aborted++;slot.controller.abort();}
    slot=null;
  }
  function observe(id,current){
    if(id===previous)return;
    clear();previous=id;
    if(id===-1||id===0||id===current)return;
    if(!rows[id]){
      lastError={id,code:'SCENE_INDEX',message:'Invalid preload index '+id};
      return;
    }
    slot={id,ready:false};
    start();
  }
  // Browser compilation itself can't be aborted. Retain at most one latest
  // hint behind a draining request. A real selection bypasses this wait.
  function start(){
    if(busy||!slot||slot.task)return;
    busy=true;
    const entry=slot,{id}=entry;
    entry.controller=new AbortController();
    const {signal}=entry.controller;
    stats.started++;
    // Don't interrupt the current tick or its command submission. Attach a
    // rejection handler before yielding. Abandoned transports can finish late.
    entry.task=Promise.resolve().then(()=>signal.aborted?null:compile(rows[id],signal))
      .then(mod=>{
        if(signal.aborted)return null;
        entry.ready=true;stats.compiled++;
        return mod;
      },error=>{
        if(!signal.aborted){
          if(slot===entry)slot=null;
          stats.failed++;
          lastError={id,code:error?.code??'SCENE_PRELOAD',message:String(error?.message??error)};
        }
        // A failed hint never suppresses or rejects an explicit selection.
        return null;
      }).finally(()=>{busy=false;start();});
  }
  function take(id){
    if(slot?.id!==id||!slot.task)return;
    const entry=slot;slot=null;
    if(entry.ready)stats.hits++;
    else stats.joined++;
    return entry;
  }
  return {bind,observe,take,clear,report:()=>({...stats,name,id:slot?.id??null,ready:!!slot?.ready,queued:!!slot&&!slot.task,
    moduleBytes:slot?.ready?rows[slot.id].bytes:0,lastError:lastError&&{...lastError}})};
}
