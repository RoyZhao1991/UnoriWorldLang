// Optional L3 boundary. Only closed WorldLang WebAssembly components run here.
// A fresh worker has no references to the player's memory, DOM or ledger.
function extensionWorker(){
  let instance,meta,io;
  self.onmessage=async({data:m})=>{
    try{
      if(m.bytes){
        const mod=await WebAssembly.compile(m.bytes);
        if(WebAssembly.Module.imports(mod).length)throw Error('Foreign imports are not supported');
        meta=JSON.parse(new TextDecoder().decode(WebAssembly.Module.customSections(mod,'world.meta')[0]));
        if(meta.batches.length||meta.sky||meta.presentation||meta.textures||meta.rigs||meta.layout.fog_regions)throw Error('Expected a standalone vector component');
        const {exports:X}=await WebAssembly.instantiate(mod);
        if(X.memory.buffer.byteLength>96*1024*1024)throw Error('Component memory budget');
        X.init();
        instance={meta,X,i32:new Int32Array(X.memory.buffer),f32:new Float32Array(X.memory.buffer)};
        io=ports(instance);
        const inputs=Object.entries(io.api.schema).filter(([,v])=>v.mode==='input');
        if(Object.keys(m.input).length!==inputs.length||inputs.some(([k,d])=>d.type!==m.types[k]))throw Error('Incompatible input schema');
      }
      io.api.write(m.input);
      const {X,i32,f32}=instance;
      // Components read migrated properties and time. The original fixed-step model remains authoritative.
      X.tick();X.view(0,1280,720);
      const {hud}=drainCommands(i32,f32,meta.layout,meta.strings);
      if(!hud.length||hud.length>4096)throw Error('Missing first frame or excessive drawing budget');
      for(const row of hud){
        const values=row.at??Object.values(row)[0];
        if(!values.every(x=>Number.isFinite(x)&&Math.abs(x)<1e6)||row.text?.length>4096)throw Error('Invalid geometry');
      }
      const output=io.api.read();
      if(m.tests)for(const [k,v] of Object.entries(m.tests)){
        if(JSON.stringify(output[k])!==JSON.stringify(v))throw Error('Postcondition failed on '+k);
      }
      self.postMessage({hud,output});
    }catch(e){self.postMessage({error:e.message});}
  };
}
export function extensionSlot(root,story){
  const ns='http://www.w3.org/2000/svg',auth=story.api;
  let live=null,old=null,pending=null,closed=false,serial=0,lastFailure=null;
  let count=0;
  const report=()=>({revision:serial,active:live?.name??null,workers:count,previous:old?.name??null,pending:pending?.name??null,
    lastFailure,output:structuredClone(live?.output),migrated:structuredClone(live?.input)});
  function close(job){
    if(!job||job.closed)return;
    job.closed=true;clearTimeout(job.deadline);
    job.svg.remove();job.worker.terminate();URL.revokeObjectURL(job.url);count--;
  }
  function discard(reason){
    const job=pending;
    if(!job)return;
    pending=null;close(job);lastFailure=reason;
    job.finish({status:'rejected',id:job.id,reason,revision:serial});
  }
  function restore(reason){
    discard(reason);
    if(!live)return;
    close(live);live=old;old=null;
    if(live)root.append(live.svg);
    serial++;lastFailure=reason==='rollback'?null:reason;
  }
  function failure(job,message){
    if(job===pending)discard(message);
    else if(job===live){restore(message);story.invalidate();}
    else if(job===old){close(old);old=null;}
  }
  function populate(job,r){
    const layer=job.layer;
    for(const row of r.hud){
      if(row.text!=null)layer.text(row.text,Float32Array.from(row.at),0);
      else{
        const [shape,values]=Object.entries(row)[0];
        layer.shape(shape,Float32Array.from(values),0,values.length);
      }
    }
    for(const item of job.labels){
      const v=item.path.split('.').reduce((a,p)=>a&&Object.hasOwn(a,p)?a[p]:undefined,job.last);
      if(v==null||!Number.isFinite(item.x)||!Number.isFinite(item.y))throw Error('Invalid label binding');
      layer.text(String(v)+' '+(item.unit??''),Float32Array.of(item.x,item.y,24,0.91,0.96,1,1,0),0);
    }
    layer.finish();
    if(!job.svg.querySelector('path,rect,line,text,circle'))throw Error('Empty vector result');
    job.output=r.output;
  }
  function project(job,s){
    const input={};
    for(const [k,{path,type}] of Object.entries(job.bindings)){
      const value=path.split('.').reduce((a,p)=>a&&Object.hasOwn(a,p)?a[p]:undefined,s);
      if(value==null)throw Error('Missing state mapping '+path);
      if(type==='f32'||type==='i32'){
        input[k]=Number(value);
        if(!Number.isFinite(input[k]))throw Error('Non-numeric projection '+path);
      }else input[k]=value;
    }
    return input;
  }
  function dispatch(job,s,bytes){
    const input=project(job,s),key=JSON.stringify(input);
    if(job.key===key||job.busy)return;
    job.key=key;job.input=input;job.busy=true;job.last=s;
    job.deadline=setTimeout(()=>failure(job,'Component timeout'),bytes?5000:1500);
    job.worker.postMessage({input,...bytes?{bytes,tests:job.tests,types:Object.fromEntries(Object.entries(job.bindings).map(([k,v])=>[k,v.type]))}:{}});
  }
  function install(m){
    if(closed||!story.accepts(m)||m.expires<Date.now()||!Number.isFinite(m.expires))return Promise.resolve({status:'rejected',reason:'Stale request'});
    if(!story.permitted(m.source,'extend'))return Promise.resolve({status:'rejected',reason:'Need extend grant'});
    if(!m.id||typeof m.name!=='string'||!m.module||m.module.length>5600000||!m.bindings||!Object.keys(m.tests??{}).length||m.resources?.length)
      return Promise.resolve({status:'rejected',reason:'Missing module, contract or resource'});
    if(!story.reserve(m.id))return Promise.resolve({status:'rejected',reason:'Duplicate or cancelled request'});
    discard('Replaced by a newer request');
    return new Promise(finish=>{
      let url;
      try{
        const bytes=Uint8Array.from(atob(m.module),c=>c.charCodeAt(0));
        const src='const ports='+ports.toString()+';const drainCommands='+drainCommands.toString()+';('+extensionWorker.toString()+')()';
        url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
        const svg=document.createElementNS(ns,'svg');
        svg.classList.add('extension');svg.setAttribute('viewBox','0 0 1280 720');
        svg.setAttribute('role','img');svg.setAttribute('aria-label',m.name);
        const worker=new Worker(url);count++;
        const job=pending={id:m.id,name:m.name,url,worker,svg,layer:vectorLayer(svg),finish,token:{...m,module:null},
          labels:structuredClone(m.labels??[]),tests:structuredClone(m.tests),bindings:structuredClone(m.bindings)};
        worker.onerror=e=>{e.preventDefault();failure(job,e.message||'Component error');};
        worker.onmessage=({data:r})=>{
          clearTimeout(job.deadline);job.busy=false;
          if(job.closed)return;
          if(r.error)return failure(job,r.error);
          try{
            populate(job,r);
            if(job===pending)job.ready=true;
          }catch(e){failure(job,e.message);}
        };
        dispatch(job,auth.state(),bytes);
      }catch(e){
        if(pending)discard(e.message);
        else{if(url)URL.revokeObjectURL(url);finish({status:'rejected',reason:e.message});}
      }
    });
  }
  function frame(){
    if(pending&&(!story.accepts(pending.token)||Date.now()>pending.token.expires))discard('Superseded branch, revision or deadline');
    if(pending?.ready){
      const job=pending;
      close(old);old=live;
      old?.svg.remove();
      live=job;pending=null;
      root.append(job.svg);
      lastFailure=null;serial++;
      story.invalidate();
      job.finish({status:'applied',id:job.id,revision:serial,step:auth.state().step,output:structuredClone(job.output)});
    }
    if(live&&!live.busy)try{dispatch(live,auth.state());}catch(e){failure(live,e.message);}
  }
  return {frame,api:{extend:install,extension:report},cancel:id=>{if(pending?.id===id)discard('Cancelled');},
    reset(){discard('Generation changed');close(old);close(live);old=live=null;serial++;},
    rollback:()=>restore('rollback'),destroy(){closed=true;discard('Player closed');close(old);close(live);live=old=null;}};
}
