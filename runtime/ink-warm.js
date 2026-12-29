// Optional lookahead for changing, tabular digit runs. Only the main thread
// rasterizes with the document fonts. The worker gets a private pixel buffer,
// no DOM references, layout state, user code, simulation memory or GPU device.
export function inkLookahead(signal,host=globalThis){
  if(!host.Worker||!host.requestIdleCallback||signal?.aborted)return;
  let worker,url,idle,closed=false,inFlight=false,ready;
  function stop(){
    closed=true;ready=null;
    if(idle!==undefined)host.cancelIdleCallback(idle);
    worker?.terminate();
    if(url)host.URL.revokeObjectURL(url);
    worker=url=undefined;
  }
  signal?.addEventListener('abort',stop,{once:true});
  function schedule(current,previous,prepare){
    if(closed||inFlight||idle!==undefined||!/^\d{1,15}$/.test(current))return;
    // Only predict the next equal-length reading. This hint cannot affect
    // the real run's binding, transition start, particle identity or cache.
    const n=Number(current),step=Number(previous)>n?-1:1;
    if(n+step<0)return;
    const guess=String(n+step).padStart(current.length,'0');
    if(guess.length!==current.length)return;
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
  function background(assemble,bands,profile,expand){
    self.onmessage=({data})=>{
      const {key,mask,w,h,width,height,count,side,ink}=data;
      const out={width,height,clusters:ink.length,status:-3,points:new Float32Array(count*4)};
      assemble(mask,w,h,width,ink,count,out,side,profile,bands);
      if(out.status!==1){self.postMessage(null);return;}
      const field=new Float32Array(4*side*side);
      expand(field,out.grid,side,width/height);
      self.postMessage({key,out,field},[out.points.buffer,out.profile.buffer,out.grid.buffer,field.buffer]);
    };
  }
  function run(job,assemble,bands,profile,expand){
    if(closed||inFlight)return;
    if(!worker){
      // Serialize complete, self-contained runtime functions, as in the
      // inverse solver. Only the data channel carries text or pixel data.
      const code='('+background+')('+[assemble,bands,profile,expand].join(',')+');';
      url=host.URL.createObjectURL(new host.Blob([code],{type:'text/javascript'}));
      worker=new host.Worker(url);
      worker.onerror=worker.onmessageerror=e=>{e.preventDefault?.();stop();};
      worker.onmessage=e=>{inFlight=false;if(!closed)ready=e.data;};
    }
    ready=null;inFlight=true;
    worker.postMessage(job,[job.mask.buffer]);
  }
  // No guessing on the read path. The caller has just measured the live
  // graphemes and rebuilt its original, font-generation-scoped cache key.
  function take(key){
    if(!ready||ready.key!==key)return;
    const hit=ready;ready=null;
    return hit;
  }
  return {schedule,run,take};
}
