import assert from 'node:assert/strict';
import {run,pseudo,pageFor,flush} from './harness.mjs';
// A readback can be retired before detail resolution or while waiting for
// mapping. A later native failure must not cross into the next renderer.
const page=pageFor('hold.wl');
for(const stage of ['map','detail'])for(const action of ['restart','destroy','loss','none','invalidate'])for(const finish of ['resolve','reject']){
 const devices=[],events=[];let env,done,blocking=true;
 const reached=Promise.withResolvers(),hold=Promise.withResolvers();
 await run(page,{expose:e=>{
   env=e;
   const {sim,ctx,el}=e;
   ctx.GPUMapMode={READ:1};ctx.location.search='?manual=1&size=16x8&diagnostics=1';
   const get=sim.gpu.requestAdapter;
   sim.gpu.requestAdapter=async(...args)=>{
     const id=devices.length,d=id?pseudo():sim;
     devices.push(d);d.device.limits=sim.device.limits;
     el.gpu.getContext=()=>d.context;
     const make=d.device.createBuffer;
     d.device.createBuffer=spec=>{
       const b=make(spec);
       if(spec.usage&ctx.GPUBufferUsage.MAP_READ){
         b.mapAsync=async()=>{events.push('map '+id);if(!id&&stage==='map'&&blocking){reached.resolve();await hold.promise;}};
         b.getMappedRange=()=>{events.push('read '+id);return new Uint8Array(spec.size).fill(60+id).buffer;};
         b.destroy=()=>events.push('destroy '+id);
       }
       return b;
     };
     const encode=d.device.createCommandEncoder;
     d.device.createCommandEncoder=()=>({...encode(),copyTextureToBuffer(){}});
     return id?d.gpu.requestAdapter(...args):get(...args);
   };
 }});
 const {wl}=env.user;
 if(stage==='detail')wl.prog.sections.detail={request:()=>{reached.resolve();return hold.promise;}};
 const read=wl.pixels(0).then(r=>{done=r?.code??r?.[0]??'empty';},e=>{done='rejected: '+e.message;});
 await reached.promise;
 if(stage==='detail')delete wl.prog.sections.detail;
 if(action==='restart')await wl.restart();
 if(action==='destroy')wl.renderer.destroy();
 if(action==='loss')devices[0].lost.resolve({reason:'unknown',message:'failure'});
 const other=[];
 if(action==='invalidate'){
   if(stage==='map'){
     for(const native of [true,false])wl.renderer.readback(0,native).then(x=>other.push(x.code));
   }
   wl.renderer.invalidateReadback();blocking=false;
 }
 await flush();
 const before=done??'pending',early=[...events];
 if(finish==='resolve')hold.resolve();else hold.reject(Error('map failure'));
 await read;await flush();

 if(action==='none')assert.equal(done,finish==='resolve'?60:'rejected: map failure');
 else{
   assert.equal(before,'E_GPU_NOT_READY');assert.equal(done,'E_GPU_NOT_READY');assert(!events.includes('read 0'));
   if(stage==='map'&&action==='invalidate'){
     assert.equal(early.filter(x=>x==='destroy 0').length,3);
     assert.deepEqual(other,['E_GPU_NOT_READY','E_GPU_NOT_READY']);
   }else if(stage==='map')assert.deepEqual(early,['map 0','destroy 0']);
   else assert.deepEqual(events,[]);
   if(action!=='destroy'){
     assert.equal((await wl.pixels(0))[0],action==='invalidate'?60:61);
     assert(wl.renderer.alive);
   }
 }
}
// At 60 Hz, 10 ms before pause plus 7 ms after resume is one step,
// independent of paused input processing or intervening device loss.
for(const loss of [false,true])for(const pause of [0,8,15,100]){
 let env,id=0,now=0;
 const callbacks=new Map(),held=Promise.withResolvers(),waiting=Promise.withResolvers();
 await run(page,{manual:false,expose:e=>{
   env=e;const {ctx,sim,el}=e;
   ctx.performance.now=()=>now;
   ctx.requestAnimationFrame=f=>{callbacks.set(++id,f);return id;};
   ctx.cancelAnimationFrame=n=>callbacks.delete(n);
   const get=sim.gpu.requestAdapter;let count=0;
   sim.gpu.requestAdapter=async(...a)=>{
     if(!count++)return get(...a);
     const d=pseudo();
     d.device.limits=sim.device.limits;el.gpu.getContext=()=>d.context;
     const make=d.device.createComputePipelineAsync;
     d.device.createComputePipelineAsync=async desc=>{const v=await make(desc);waiting.resolve();await held.promise;return v;};
     return d.gpu.requestAdapter(...a);
   };
 }});
 const {user:{wl},sim}=env;
 async function frame(delta){now+=delta;for(const [n,f] of [...callbacks]){callbacks.delete(n);await f(now);}}
 await frame(10);wl.world.pause();
 if(loss){
  sim.lost.resolve({reason:'unknown'});await waiting.promise;await frame(105);held.resolve();await flush();
 }
 assert(wl.world.paused);
 wl.push('key',wl.prog.meta.keys.KeyR,1);
 if(pause)await frame(pause);
 const before=wl.state('hold.steps');
 const clicksPaused=wl.state('hold.clicks');
 await wl.step(1);
 const clicksStepped=wl.state('hold.clicks');
 const pausedTicks=wl.world.metrics().ticks;
 wl.world.resume();
 await frame(7);
 const after=wl.state('hold.steps');
 assert.deepEqual([before,after,clicksPaused,clicksStepped,pausedTicks],[0,1,Number(pause>0),1,0]);
}
