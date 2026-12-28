// A page owns one lazy pool for all its maps. Transfer complete chart
// blocks rather than sharing mutable data. This also works on file: pages
// without cross-origin isolation. A worker never accesses the GPU or Wasm.
export function mapBuilder(kernel,platform=globalThis){
  const {whole,join}=kernel();
  let url=null,disabled=false,closed=false,sequence=0;
  const pool=[];
  class EquationError extends RangeError{}
  const stats={workers:0,builds:0,ranges:0,transferred:0,unavailable:0};
  function stop(){
    for(const {worker,pending} of pool){
      worker.terminate();
      for(const {reject} of pending.values())reject(Error('Map worker stopped'));
      pending.clear();
    }
    pool.length=stats.workers=0;
    if(url)platform.URL.revokeObjectURL(url);
    url=null;
  }
  function create(){
    if(!url){
      // kernel is generated from the same compiler modules as the
      // synchronous implementation. Only numeric parameters are messaged.
      const source='const {piece}=('+kernel.toString()+')();\n'+
        'onmessage=({data:{ticket,args}})=>{try{'+
        'const value=piece(...args);postMessage({ticket,value},[value.block.buffer]);'+
        '}catch(e){postMessage({ticket,error:e.message});}};';
      url=platform.URL.createObjectURL(new platform.Blob([source],{type:'text/javascript'}));
    }
    const worker=new platform.Worker(url),pending=new Map();
    worker.onmessage=({data:{ticket,value,error}})=>{
      const job=pending.get(ticket);
      if(!job)return;
      pending.delete(ticket);
      if(error!==undefined)job.reject(new EquationError(error));
      else job.resolve(value);
    };
    worker.onmessageerror=worker.onerror=e=>{
      e.preventDefault?.();
      disabled=true;
      stop();
    };
    function send(args){
      const ticket=++sequence;
      return new Promise((resolve,reject)=>{
        pending.set(ticket,{resolve,reject});
        try{worker.postMessage({ticket,args});}
        catch(e){pending.delete(ticket);reject(e);}
      });
    }
    pool.push({worker,pending,send});
    stats.workers=pool.length;
  }
  async function parallel(i,values,domain,config){
    if(closed)throw Error('Map builder closed');
    // Bound worker startup and host memory on small machines and small
    // jobs. Total partition width is independent of the camera and pixels.
    const n=config.nx*config.ny;
    const count=Math.min(8,Math.max(1,(platform.navigator?.hardwareConcurrency||1)-1),Math.floor(n/2048));
    if(disabled||count<2||!platform.Worker)return whole(i,values,domain,config);
    let parts;
    try{
      while(pool.length<count)create();
      parts=await Promise.all(pool.slice(0,count).map(({send},k)=>
        send([i,values,domain,config,Math.floor(k*n/count),Math.floor((k+1)*n/count)])));
    }catch(e){
      if(closed||e instanceof EquationError)throw e;
      disabled=true;stats.unavailable++;stop();
      return whole(i,values,domain,config);
    }
    const result=join(parts,config);
    stats.builds++;stats.ranges+=count;
    for(const p of parts)stats.transferred+=p.block.byteLength;
    return result;
  }
  return Object.assign(whole,{parallel,stats,close(){closed=true;stop();}});
}
