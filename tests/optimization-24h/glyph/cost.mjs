import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {build,launch,page,environment,save} from './tools.mjs';
import {costTrace} from './cost-trace.mjs';
import {measureDigits} from './digit-trace.mjs';
const file=process.argv[2],digits=process.argv.includes('--digits');
const {pages,meta}=await build(digits?measureDigits:costTrace),runs=[];

// The dedicated Chrome instance and its children are the only descendants
// of this standalone script besides each short-lived ps invocation. Retain
// only aggregate counts, memory and time, never process names or IDs.
function processMonitor(){
  const seen=new Map(),samples=[];
  let t=performance.now(),cpu=0;
  function sample(){
    const result=spawnSync('ps',['-A','-o','pid=,ppid=,time=,rss='],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    const rows=result.stdout.trim().split('\n').map(line=>line.trim().split(/\s+/));
    const tracked=new Set([String(process.pid)]);
    for(let n=0;n!==tracked.size;){
      n=tracked.size;
      for(const [id,parent] of rows)if(tracked.has(parent)&&id!==String(result.pid))tracked.add(id);
    }
    let bytes=0;
    tracked.delete(String(process.pid));
    for(const [id,,time,rss] of rows)if(tracked.has(id)){
      const value=time.split(':').reduce((a,b)=>a*60+Number(b),0);
      assert.ok(Number.isFinite(value));
      if(samples.length)cpu+=Math.max(0,value-(seen.get(id)??0));
      seen.set(id,value);
      bytes+=Number(rss)*1024;
    }
    assert.ok(bytes>0);
    samples.push([performance.now()-t,cpu,bytes,tracked.size]);
  }
  sample();
  const interval=setInterval(sample,1000);
  return ()=>{clearInterval(interval);sample();return samples;};
}
async function performanceCounters(p){
  const {metrics}=await p.cdp('Performance.getMetrics');
  const keys=['TaskDuration','LayoutDuration','RecalcStyleDuration','ScriptDuration','V8CompileDuration','JSHeapUsedSize'];
  return Object.fromEntries(metrics.filter(m=>keys.includes(m.name)).map(m=>[m.name,m.value]));
}
for(const width of [1920,3840])for(const id of width===1920?['base','next']:['next','base']){
  const b=await launch({width,height:width*9/16,developer:false});
  try{
    const p=await page(b,pages[id]);
    const info=await environment(p,width);
    await p.cdp('Performance.enable');
    const start=await performanceCounters(p),stop=processMonitor();
    const backing=[];
    let data,samples;
    const probe=()=>backing.push(p.cdp('Runtime.getHeapUsage').then(h=>h.backingStorageSize));
    if(digits)probe();
    const interval=digits&&setInterval(probe,500);
    try{
      data=await p.ev(`(async()=>{
        const changes=[];
        for(let i=1,last='';i<=1300;i++){
          await new Promise(r=>requestAnimationFrame(r));
          if(wl.step(1)||!wl.frame(0))throw Error('cost frame '+i);
          const ink=wl.io.imprint('figure'),o=wl.io.state().outputs;
          if(o.beat!==i||o.status||o.fault||ink.text!==String(o.degree)||ink.status!==1)throw Error('state '+i);
          if(last!==ink.text){changes.push([i,ink.text,wl.hash()]);last=ink.text;}
        }
        await wl.renderer.device.queue.onSubmittedWorkDone();
        return {...__glyphCost,changes,issues:wl.io.diagnose(),lost:wl.lost,errors:wl.renderer.errors};
      })()`,90000);
    }finally{clearInterval(interval);samples=stop();}
    if(digits)data.backing=await Promise.all(backing);
    const end=await performanceCounters(p);
    const heap=await p.cdp('Runtime.getHeapUsage');
    assert.deepEqual(p.errors(),[]);
    assert.deepEqual(data.issues,[]);assert.deepEqual(data.errors,[]);
    assert.equal(data.lost,0);assert.equal(data.changes.length,30);
    if(runs.length)assert.deepEqual(data.changes,runs[0].changes);
    console.log(width,id,'tasks',data.worker.length,'worker ms',
      data.worker.reduce((sum,r)=>sum+r[0]+r[1],0).toFixed(1),'CPU seconds',samples.at(-1)[1].toFixed(2));
    runs.push({width,id,info,start,end,samples,heap,...data});
  }finally{await b.close();}
}
save(file,{meta,runs});
