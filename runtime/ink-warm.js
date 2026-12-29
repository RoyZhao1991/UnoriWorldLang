// Optional lookahead for tabular digits and declared typefaces. Only the main thread
// rasterizes with the document fonts. The worker gets a private pixel buffer,
// no DOM references, layout state, user code, simulation memory or GPU device.
export function inkLookahead(signal,host=globalThis){
  if(!host.Worker||!host.requestIdleCallback||signal?.aborted)return;
  let worker,url,idle,closed=false,inFlight=false,ready,spare,origin,expired=false;
  const issued=new WeakSet();
  // Only expendable Worker results may be recycled. The caller has copied
  // these bytes, never adopted the buffer. A weak single-slot pool lets the
  // browser free it even when this view is retained but no longer changing.
  function release(field){
    if(!closed&&issued.delete(field))save(field);
  }
  function save(field){
    if(!field||typeof WeakRef!=='function')return;
    if(!field.byteOffset&&field.byteLength&&field.byteLength===field.buffer.byteLength)
      spare=new WeakRef(field);
  }
  function stop(){
    closed=true;ready=spare=null;
    if(idle!==undefined)host.cancelIdleCallback(idle);
    worker?.terminate();
    if(url)host.URL.revokeObjectURL(url);
    worker=url=undefined;
  }
  signal?.addEventListener('abort',stop,{once:true});
  const digits=text=>/^\d{1,15}$/.test(text);
  const eligible=(text,count,side)=>count<=65536&&side<=1024&&digits(text);
  function schedule(current,previous,prepare,face,tabular=true){
    if(closed||inFlight||idle!==undefined)return;
    // Only predict the next equal-length reading. This hint cannot affect
    // the real run's binding, transition start, particle identity or cache.
    let guess;
    if(tabular&&digits(current)){
      const n=Number(current),step=Number(previous)>n?-1:1;
      const value=String(n+step).padStart(current.length,'0');
      if(n+step>=0&&value.length===current.length)guess=value;
    }
    if(!guess&&!face)return;
    let retries=0;
    const onIdle=deadline=>{
      idle=undefined;
      if(closed)return;
      if(deadline.timeRemaining()<3){
        if(++retries<=6)idle=host.requestIdleCallback(onIdle);
        return;
      }
      try{prepare(guess);}catch{stop();}
    };
    idle=host.requestIdleCallback(onIdle);
  }
  function background(assemble,bands,profile,expand,match){
    self.onmessage=({data})=>{
      const {key,mask,w,h,width,height,count,side,ink,afterText}=data;
      const aspect=width/height;
      const out={width,height,clusters:data.clusters??ink.length,status:-3,points:new Float32Array(count*4)};
      assemble(mask,w,h,width,ink,count,out,side,profile,bands,!!data.face);
      if(out.status!==1){self.postMessage(null);return;}
      const field=data.scratch??new Float32Array(4*side*side);
      expand(field,out.grid,side,aspect);
      const transfer=[field.buffer,out.points.buffer,out.profile.buffer,out.grid.buffer];
      if(out.alpha)transfer.push(out.alpha.buffer);
      let plan;
      const old=data.reverse;
      if(old&&Intl.Segmenter){
        const proof={},beforeText=old.text;
        const order=match(old.points,out.points,{beforeText,afterText,aspect},proof);
        if(proof.stable){
          const map=Uint16Array.from(order);
          plan={key:old.key,serial:old.serial,beforeText,afterText,aspect,map};
          transfer.push(map.buffer);
          if(old.aspect===aspect){
            out.back={key:old.key,serial:old.serial,aspect,map:proof.reverse};
            transfer.push(out.back.map.buffer);
          }
        }
      }
      self.postMessage({key,out,field,plan},transfer);
    };
  }
  function run(job,assemble,bands,profile,expand,match){
    if(closed||inFlight)return;
    if(!worker){
      // Serialize complete, self-contained runtime functions, as in the
      // inverse solver. Only the data channel carries text or pixel data.
      const code='('+background+')('+[assemble,bands,profile,expand,match].join(',')+');';
      url=host.URL.createObjectURL(new host.Blob([code],{type:'text/javascript'}));
      worker=new host.Worker(url);
      worker.onerror=worker.onmessageerror=e=>{e.preventDefault?.();stop();};
      worker.onmessage=e=>{
        inFlight=false;
        if(closed)return;
        if(expired)save(e.data?.field);
        else ready=e.data;
      };
    }
    const scratch=ready?.field??spare?.deref();
    spare=ready=null;inFlight=true;origin=job.reverse?.key;expired=false;
    const transfer=[job.mask.buffer];
    if(scratch&&scratch.length===4*job.side*job.side){
      job.scratch=scratch;
      transfer.push(scratch.buffer);
    }
    if(job.reverse)transfer.push(job.reverse.points.buffer);
    worker.postMessage(job,transfer);
  }
  // No guessing on the read path. The caller has just measured the live
  // graphemes and rebuilt its original, font-generation-scoped cache key.
  function take(key,before){
    if(!ready||ready.key!==key){
      if(before!==undefined&&before===origin){
        expired=true;
        save(ready?.field);ready=null;
      }
      return;
    }
    const hit=ready;
    if(hit.field)issued.add(hit.field);
    ready=null;return hit;
  }
  return {schedule,run,take,release,eligible};
}
