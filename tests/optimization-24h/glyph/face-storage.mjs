// Browser-only diagnostic. No storage measurements or explicit collections
// in the release, image-difference or latency comparisons.
export function inspectTransfers(){
  const log=globalThis.__inkTransfers={events:[],started:performance.now()};
  if(!globalThis.Worker)return;
  const size=value=>value?.byteLength??0;
  globalThis.Worker=class extends Worker{
    constructor(...args){
      super(...args);
      this.addEventListener('message',event=>{
        const job=event.data;
        if(!job?.out?.grid)return;
        log.events.push({at:performance.now(),side:'receive',bytes:
          ['profile','points','grid','alpha'].reduce((n,name)=>n+size(job?.out?.[name]),size(job?.field)),
          grid:size(job?.out?.grid),alpha:size(job?.out?.alpha),field:size(job?.field)});
      });
    }
    postMessage(job,list){
      if(!job?.mask||!Array.isArray(list))return super.postMessage(job,list);
      log.events.push({at:performance.now(),side:'send',bytes:list.reduce((n,b)=>n+b.byteLength,0),
        mask:size(job.mask),scratch:size(job.scratch),face:!!job.face});
      return super.postMessage(job,list);
    }
  };
}

export function recordHeap(p){
  const requests=[];
  const take=()=>requests.push(p.cdp('Runtime.getHeapUsage').then(({backingStorageSize,usedSize})=>
    [performance.now(),backingStorageSize,usedSize]));
  take();
  const timer=setInterval(take,33);
  return async()=>{clearInterval(timer);take();return Promise.all(requests);};
}
export async function afterRun(p,samples){
  // Only the post-run probe waits for asynchronous work. Finish every
  // pending idle task and collect AFTER all timestamps and status checks.
  const transfers=await p.ev(`(async()=>{
    const trace=__inkTransfers;
    await new Promise(r=>setTimeout(r,160));
    for(let i=0;i<50&&trace.events.filter(e=>e.side==='send').length>
      trace.events.filter(e=>e.side==='receive').length;i++)await new Promise(r=>setTimeout(r,40));
    return trace;
  })()`);
  const idle=await p.cdp('Runtime.getHeapUsage');
  await p.cdp('HeapProfiler.collectGarbage');
  const collected=await p.cdp('Runtime.getHeapUsage');
  return {samples,transfers,idle,collected};
}
