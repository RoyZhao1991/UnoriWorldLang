// A scene is just one compiler-owned module. Never evaluate a downloaded
// script or follow a path read from the simulation output.
export async function readScenePage(row,page,signal,stats){
  const [url,length]=page??[];
  function fail(code,message){
    throw Object.assign(Error(message),{code,details:{scene:row.id}});
  }
  if(typeof url!=='string'||!/^[0-9a-f]{64}\.wlp$/.test(url)||
    !Number.isSafeInteger(length)||length<=0||!Number.isSafeInteger(row.bytes)||row.bytes<=0)
    fail('SCENE_PAGE','Invalid scene manifest');
  signal.throwIfAborted();
  stats.requests++;
  const start=performance.now();
  let fetched=false;
  try{
    const response=await fetch(url,{signal});
    if(!response.ok)fail('SCENE_HTTP','HTTP '+response.status);
    signal.throwIfAborted();
    const reader=response.body?.getReader();
    if(!reader)fail('SCENE_PAGE','Empty scene response');
    const bytes=new Uint8Array(length);
    let used=0;
    try{
      for(;;){
        const {done,value}=await reader.read();
        signal.throwIfAborted();
        if(done)break;
        stats.received+=value.byteLength;
        if(value.byteLength>length-used)fail('SCENE_PAGE','Scene page exceeds expected length');
        bytes.set(value,used);used+=value.byteLength;
      }
    }catch(error){
      reader.cancel().catch(()=>{});
      throw error;
    }finally{reader.releaseLock();}
    stats.downloadMs+=performance.now()-start;
    fetched=true;
    if(used!==length)fail('SCENE_PAGE','Unexpected scene page length');
    if(!await matchesPage(bytes,url))fail('SCENE_PAGE','Scene page content mismatch');
    signal.throwIfAborted();
    const data=await unzip(bytes);
    if(data.byteLength!==row.bytes)fail('SCENE_PAGE','Unexpected scene module length');
    signal.throwIfAborted();
    stats.ready++;
    return data;
  }catch(error){
    if(signal.aborted)stats.aborted++;
    else stats.failed++;
    throw error;
  }finally{
    if(!fetched)stats.downloadMs+=performance.now()-start;
    stats.totalMs+=performance.now()-start;
  }
}
