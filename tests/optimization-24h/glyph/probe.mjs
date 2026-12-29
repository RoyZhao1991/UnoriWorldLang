import assert from 'node:assert/strict';
import {build,resources,launch,page,environment,save} from './tools.mjs';
const file=process.argv[2];
import {trace} from './trace.mjs';
const {pages,meta}=await build(trace),runs=[];
for(const width of [1920,3840])for(const id of ['base','next']){
  const b=await launch({width,height:width*9/16,developer:false});
  try{
    const p=await page(b,pages[id],'('+resources+')()');
    const info=await environment(p,width);
    await p.ev(`(async()=>{
      for(let i=1;i<=1300;i++){
        await new Promise(r=>requestAnimationFrame(r));
        const t=performance.now();
        if(wl.step(1)||!wl.frame(0))throw Error('probe '+i);
        const submit=performance.now();
        const ink=wl.io.imprint('figure'),o=wl.io.state().outputs;
        if(o.beat!==i||o.status||o.fault||ink.text!==String(o.degree)||ink.status!==1)throw Error('state '+i);
        if(__ink.draws.at(-1)?.[1]!==ink.text)__ink.draws.push([i,ink.text,submit-t,wl.hash()]);
      }
      await wl.renderer.device.queue.onSubmittedWorkDone();
    })()`,90000);
    const data=await p.ev('({...__ink,resources:orbitBytes(),issues:wl.io.diagnose(),lost:wl.lost,errors:wl.renderer.errors})');
    const heap=await p.cdp('Runtime.getHeapUsage');
    assert.deepEqual(p.errors(),[]);
    assert.deepEqual(data.issues,[]);
    assert.deepEqual(data.errors,[]);
    assert.ok(!data.lost);
    console.log(width,id,data.matches.length,data.matches.filter(r=>r[3]).length,'prefetch',data.reads.filter(r=>r[5]).length);
    runs.push({width,id,info,heap,...data});
  }finally{await b.close();}
}
save(file,{meta,runs});
