// Compare the previous all-global GPU network with the compiler-generated
// tiled operator. Inputs, destination, queue, reference order and adapter
// are shared. Only completed work is measured. GPU reads follow timing.
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir,cpus} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {build} from './util.mjs';

async function measure(count,n){
  const g=wl.world.compute,queue=wl.renderer.device.queue;
  const old=()=>g.sort('scores','ids');
  const compiled=()=>g.run('nearest');
  const ref=Array.from({length:count},(_,i)=>i).sort((a,b)=>(a*17%311)-(b*17%311));
  const checks=[];
  const check=async fn=>{
    const before=g.stats.sortPasses;
    fn();const ids=await g.read('ids');
    if(ids.some((v,i)=>v!==ref[i]))throw Error('Rank mismatch');
    checks.push({passes:g.stats.sortPasses-before,entries:ids.length});
  };
  await check(old);await check(compiled);
  for(let i=0;i<8;i++){old();compiled();}
  await queue.onSubmittedWorkDone();
  const before=g.stats.downloaded;
  const ms=[[],[]];
  for(let i=0;i<n;i++){
    for(const k of i%2?[1,0]:[0,1]){
      const invoke=k?compiled:old;
      const t=performance.now();invoke();await queue.onSubmittedWorkDone();
      ms[k].push(performance.now()-t);
    }
  }
  const traffic=g.stats.downloaded-before;
  await check(old);await check(compiled);
  const summary=a=>{
    const sorted=a.slice().sort((a,b)=>a-b),pick=q=>sorted[Math.ceil(n*q)-1];
    return {median:pick(.5),p95:pick(.95),p99:pick(.99),samples:a};
  };
  return {gpu:wl.renderer.info,agent:navigator.userAgent,count,n,checks,readbackDuringTiming:traffic,
    allocatedBytes:g.stats.bytes,legacy:summary(ms[0]),compiled:summary(ms[1])};
}
const dir=mkdtempSync(join(tmpdir(),'wl-rank-bench-'));
const b=await launch({width:320,height:180,developer:false});
const rows=[];
try{
  for(const count of [259,8193,65536]){
    const code=`storage scores:[i32;${count}]
      storage ids:[i32;${count}]
      compute seed(i) start -> scores {return i*17%311}
      compute nearest manual -> ids = argsort(scores)`;
    const c=build(code,{portable:true});
    const path=join(dir,count+'.html');
    writeFileSync(path,webPage(c));
    const start=performance.now(),p=await b.page(pathToFileURL(path).href+'?manual=1&size=320x180');
    try{
      await p.ready();const readyMs=performance.now()-start;
      const row=await p.ev('('+measure+')('+count+',101)',120000);
      assert.equal(row.readbackDuringTiming,0);
      assert.equal(row.gpu.fallback,false);
      assert.deepEqual(p.errors(),[]);
      rows.push({...row,readyMs,compileMs:c.ms.total,wasmBytes:c.wasm.byteLength});
    }finally{await p.close();}
  }
  console.log(JSON.stringify({units:'ms',cpu:cpus()[0].model,rows},null,2));
}finally{await b.close();rmSync(dir,{recursive:true,force:true});}
