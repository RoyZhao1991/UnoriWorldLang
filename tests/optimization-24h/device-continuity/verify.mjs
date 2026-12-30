// The actual emitted JavaScript and Wasm run in a local VM. The mock tracks
// small buffer writes, copies, clears and map settlement. It never executes
// WGSL or fabricates a visual reference. All nonzero markers below are host writes.
import {run,pseudo,flush,pageFor} from '../device-resume/harness.mjs';
import assert from 'node:assert/strict';
const pages=new Map();
function program(name,release=false){
 const key=name+'-'+release;
 if(!pages.has(key))pages.set(key,pageFor('../device-continuity/'+name+'.wl',release));
 return pages.get(key);
}
function transport(d,ctx,blocked,log){
 const mem=new WeakMap(),device=d.device,encoder=device.createCommandEncoder,create=device.createBuffer;
 const transfers=new WeakMap();
 const pipeline=desc=>{
   const operation=desc.compute?.entryPoint??desc.vertex?.entryPoint??'other';
   log.issued.push(operation);
   return {key:operation,getBindGroupLayout:k=>({key:operation,k})};
 };
 device.createComputePipeline=device.createRenderPipeline=pipeline;
 device.createBuffer=desc=>{
   const b=create(desc);
   if(desc.size<=8192){
     const raw=new Uint8Array(desc.size);
     mem.set(b,raw);
     if(desc.usage&ctx.GPUBufferUsage.MAP_READ){
       b.mapAsync=async()=>{log.maps.push(desc.size);if(blocked.active){blocked.reached.resolve();await blocked.hold.promise;}};
       b.getMappedRange=(start=0,n=desc.size-start)=>raw.buffer.slice(start,start+n);
       b.unmap=()=>{};
     }
   }
   return b;
 };
 const write=device.queue.writeBuffer,submit=device.queue.submit;
 device.queue.writeBuffer=(b,at,src,start=0,size)=>{
   if(mem.has(b)){
     const stride=src.BYTES_PER_ELEMENT??1;
     const data=new Uint8Array(src.buffer??src,(src.byteOffset??0)+start*stride,size==null?src.byteLength-start*stride:size*stride);
     mem.get(b).set(data,at);log.writes.push([b.size,at,data.length]);
   }
   return write(b,at,src,start,size);
 };
 device.createCommandEncoder=()=>{
   const e=encoder(),ops=[],finish=e.finish;
   e.clearBuffer=(buf,start=0,size=buf.size-start)=>ops.push(()=>mem.get(buf)?.fill(0,start,start+size));
   e.copyBufferToBuffer=(a,at,b,bt,n)=>ops.push(()=>{
     if(mem.has(a)&&mem.has(b))mem.get(b).set(mem.get(a).subarray(at,at+n),bt);
   });
   e.finish=()=>{const key=finish();transfers.set(key,ops);return key;};
   return e;
 };
 device.queue.submit=jobs=>{
   for(const key of jobs)for(const copy of transfers.get(key)??[])copy();
   return submit(jobs);
 };
}
async function open(entry,{release=false,trace=true,mode=''}={}){
 const devices=[],logs=[],warnings=[],interrupted=Promise.withResolvers();
 const blocked={active:false,reached:Promise.withResolvers(),hold:Promise.withResolvers()};
 let env;
 await run(program(entry,release),{manual:true,trace,expose:e=>{
   env=e;
   const {ctx,sim,el}=e;
   Object.assign(ctx,{GPUMapMode:{READ:1},Uint8Array,Uint16Array,Uint32Array,Int32Array,Float32Array});
   ctx.console={...console,warn(...a){warnings.push(a[0]);}};
   ctx.location.search='?manual=1&size=16x8'+(trace?'&diagnostics=1':'');
   const get=sim.gpu.requestAdapter;
   sim.gpu.requestAdapter=async(...args)=>{
     const id=devices.length,d=id?pseudo():sim;
     devices.push(d);d.device.limits=sim.device.limits;el.gpu.getContext=()=>d.context;
     const log={issued:[],maps:[],writes:[],textureCopies:0};logs.push(log);
     transport(d,ctx,id?{active:false}:blocked,log);
     const enc=d.device.createCommandEncoder;
     d.device.createCommandEncoder=()=>{
       const e=enc();
       e.copyTextureToBuffer=()=>{log.textureCopies++;};
       return e;
     };
     d.device.limits.maxTextureDimension2D=4096;
     if(mode==='twice'&&id===1){
       const make=d.device.createComputePipelineAsync;
       d.device.createComputePipelineAsync=async spec=>{
         const result=await make(spec);
         d.lost.resolve({reason:'unknown',message:'second interruption'});
         await interrupted.promise;return result;
       };
     }
     return id?d.gpu.requestAdapter(...args):get(...args);
   };
 }});
 return {wl:env.user.wl,devices,logs,warnings,blocked,interrupted};
}

for(const mode of ['normal','lost','explicit','pending-ok','pending-reject','export-ok','export-reject','twice','restart']){
 const {wl,devices,logs,blocked,interrupted}=await open('state',{mode});
 const key=name=>{for(const action of [1,0])wl.push('key',wl.prog.meta.keys[name],action);};
 const info=()=>({steps:wl.state('state.steps'),world:wl.world.metrics().ticks,cloud:wl.world.cloud.stats.steps,
   selected:wl.world.cloud.stats.selected,lost:wl.lost,recovered:wl.recovered,trap:wl.trap,fail:wl.diagnostics().failures.map(x=>x.code)});
 const digest=s=>({steps:s.ticks,clock:s.clock.clock,shadow:s.compute.data[0][0],cells:Array.from(s.compute.data[1]),
   manual:s.compute.steps.manual,cloud:s.cloud.steps,elapsed:s.cloud.elapsed,selected:s.cloud.selected,gravity:s.cloud.config.gravity,
   marker:new Float32Array(s.cloud.particles)[24],generation:new Uint32Array(s.cloud.particles)[37],history:new Uint8Array(s.cloud.history)[0],
   checkpoint:!!s.checkpoint,prior:s.checkpoint?.compute.data[1][0]});
 const set=(value)=>{
   const {compute,cloud}=wl.world;
   compute.run('recalc',0);
   compute.write('cells',[value,value+1,value+2,value+3]);
   cloud.configure({gravity:[0,-value,0]});
   cloud.write(1,[{position:[value,2,3],velocity:[4,5,6],generation:9,data:73}]);cloud.select(2,9);
 };
 const output={mode};
 await wl.step(2);set(71);
 output.initial=info();output.mapsBeforeSnapshot=[...logs[0].maps];
 const cloud=await wl.world.cloud.snapshot();new Uint8Array(cloud.history).fill(18);
 wl.world.cloud.restore(cloud);
 key('KeyS');await wl.step(1);
 set(91);await wl.step(1);
 const saved=await wl.world.snapshot();
 output.before={...info(),state:digest(saved)};
 assert.deepEqual(output.mapsBeforeSnapshot,[]);
 const old=wl.world;
 if(mode==='restart'){
   await wl.restart();
   const current=await wl.world.snapshot();
   assert.equal(current.checkpoint,undefined);assert.equal(current.clock.clock,0);
   assert.equal(wl.world.recovery,null);assert.equal(wl.diagnostics().recoveries.length,0);
   assert.throws(()=>old.restore(saved),{code:'E_GPU_NOT_READY'});
   output.after=digest(current);console.log(JSON.stringify(output));continue;
 }
 let task,settled=false,response;
 if(mode.startsWith('pending')||mode.startsWith('export')){
   blocked.active=true;
   if(mode.startsWith('pending'))key('KeyS');
   const future=mode.startsWith('pending')?wl.step(3):wl.world.snapshot();
   task=Promise.resolve(future).then(v=>{settled=true;response=v?.schema?digest(v):v;},e=>{settled=true;response=e.message;});
   await blocked.reached.promise;
 }
 if(mode!=='normal'){
   devices[0].lost.resolve({reason:'unknown',message:'lost'});await flush();
   if(mode==='twice'){interrupted.resolve();await flush();}
   const log=logs.at(-1);output.reopen={...info(),settled,response,status:wl.world.recovery,report:wl.diagnostics().recoveries,issued:log.issued,maps:[...log.maps],
    particleWrites:log.writes.filter(([n])=>n===384||n===128)};
   output.after=digest(await wl.world.snapshot());
   const status=wl.world.recovery;
   assert.equal(status.partial,true);assert.equal(status.checkpoint,'available');
   assert.equal(status.cpu[0].name,'shadow');assert.deepEqual([...status.independent],['cells']);assert.deepEqual([...status.manual],['cells']);
   assert.equal(status.pending,mode.startsWith('pending')?'checkpoint':null);
   assert.equal(status.snapshotsInterrupted,Number(mode.startsWith('export')));
   assert.equal(output.reopen.lost,mode==='twice'?2:1);assert.equal(output.reopen.recovered,1);
   assert.equal(output.reopen.report.length,1);assert.equal(output.reopen.maps.length,0);
   assert.equal(output.reopen.steps,mode.startsWith('pending')?5:4);
   assert.equal(output.after.shadow,output.reopen.steps);
   assert.equal(output.after.clock,output.reopen.steps*saved.clock.clock/4);
   assert.equal(output.after.checkpoint,true);assert.equal(output.after.prior,71);
   assert.equal(output.after.cloud,0);assert.equal(output.after.gravity[1],-91);
   assert.equal(output.reopen.selected,null);assert.equal(output.after.manual,0);
   assert.equal(output.after.history,0);assert.deepEqual(output.after.cells,[0,0,0,0]);
   await assert.rejects(()=>old.snapshot(),{code:'E_GPU_NOT_READY'});
   assert.throws(()=>old.restore(saved),{code:'E_GPU_NOT_READY'});
   if(task){
     assert(settled);assert.equal(response?.code,'E_GPU_NOT_READY');
     if(mode.endsWith('reject'))blocked.hold.reject(Error('snapshot device loss'));else blocked.hold.resolve();
     await task;await flush();output.late={settled,response,current:digest(await wl.world.snapshot())};
     assert.deepEqual(output.late.current,output.after);
   }
 }
 if(mode==='explicit'){
   wl.world.restore(saved);
   output.restored={...info(),state:digest(await wl.world.snapshot())};
   assert.deepEqual(output.restored.state,output.before.state);
 }
 key('KeyL');await wl.step(1);output.recall=info();
 if(!wl.trap)output.recall.state=digest(await wl.world.snapshot());
 assert.equal(wl.trap,null);assert.equal(output.recall.state.clock,3*saved.clock.clock/4);
 assert.deepEqual(output.recall.state.cells,[71,72,73,74]);assert.equal(output.recall.state.history,18);
 assert.equal(output.recall.state.gravity[1],-71);assert.equal(output.recall.state.selected.id,2);
 assert.equal(output.recall.state.marker,71);assert.equal(output.recall.state.generation,9);
 assert.equal(output.recall.state.manual,1);
 console.log(JSON.stringify(output));
}

for(const release of [false,true])for(const entry of ['state','feedback'])for(const trace of [true,false]){
 const {wl,devices,logs,warnings}=await open(entry,{release,trace});
 if(entry==='state'){
   wl.world.cloud.configure({gravity:[0,-77,0]});wl.world.cloud.select(2,9);
   wl.world.compute.write('cells',[71,72,73,74]);
 }
 devices[0].lost.resolve({reason:'unknown',message:'lost'});await flush();
 assert.equal(devices.length,2);
 const status=wl.world.recovery;
 const report=wl.diagnostics?.()?.recoveries;
 assert.equal(status.partial,true);assert.equal(status.clock,'retained');
 assert.equal(warnings.filter(k=>k==='W_GPU_STATE_RESET').length,1);
 assert.equal(status.checkpoint,'none');
 if(trace)assert.equal(report?.length,1);else assert.equal(report,undefined);
 assert.deepEqual(logs[1].maps,logs[0].maps);
 if(entry==='feedback'){
  assert.equal(status.start[0].source,'seeds');assert.equal(status.cpu[0].refreshAfterStart,true);
  assert.deepEqual([...status.feedback],['history']);
  if(!release)assert.equal(status.start[0].name,'feedback.started');
 }else{
  assert.equal(wl.world.cloud.settings().gravity[1],-77);
  assert.deepEqual([...status.independent],['cells']);
  assert.equal(status.cloud.previousSelection,2);
 }
 console.log(JSON.stringify({entry,release,trace,status,maps:logs[1].maps}));
}

const stages=['compute','cloud','cinema'];
for(const release of [false,true])for(const mode of ['ok','reject','active-reject']){
 const {wl,devices,logs,blocked}=await open('parts',{release}),old=wl.world;
 old.cinema.set({exposure:1.25,contrast:1.25});
 old.cinema.lights([{color:[0.5,0.25,0.75],radius:1,position:[1,2,3]}]);
 const scene=old.cinema.save();
 assert(old.cinema.stats.history>0);
 assert.equal(logs[0].maps.length,0);
 blocked.active=true;
 let observed;
 const tasks=Promise.allSettled(stages.map(k=>old[k].snapshot())).then(xs=>{observed=xs;});
 await blocked.reached.promise;
 await flush(); assert.equal(observed,undefined);
 assert.equal(logs[0].textureCopies,1);
 assert.equal(logs[0].maps.length,5);
 const producerError=Error('active map failed');
 if(mode==='active-reject'){
   blocked.hold.reject(producerError);
   await tasks;
   for(const x of observed){assert.equal(x.status,'rejected');assert.equal(x.reason,producerError);}
   assert.equal(wl.world,old);assert.equal(wl.world.recovery,null);
   console.log(JSON.stringify({release,mode,errors:observed.map(x=>x.reason.message)}));
   continue;
 }
 devices[0].lost.resolve({reason:'unknown',message:'component interruption'});
 await flush();
 assert.equal(devices.length,2);assert.notEqual(wl.world,old);
 assert.equal(wl.world.recovery.snapshotsInterrupted,3);
 assert.equal(wl.world.recovery.cinema.controls,'retained');
 assert.equal(wl.world.recovery.cinema.historyLost,true);
 assert.deepEqual(wl.world.cinema.save(),scene);
 assert.equal(logs[1].maps.length,0);
 assert.equal(logs[1].textureCopies,0);
 assert(observed);
 for(const [i,x]of observed.entries()){
   assert.equal(x.status,'fulfilled');
   assert.equal(x.value?.code,'E_GPU_NOT_READY');
   assert.equal(x.value.details.stage,stages[i]);
   await assert.rejects(()=>old[stages[i]].snapshot(),{code:'E_GPU_NOT_READY'});
 }
 if(mode==='reject')blocked.hold.reject(producerError);else blocked.hold.resolve();
 await tasks;await flush();
 assert.deepEqual(wl.world.cinema.save(),scene);
 assert.equal(wl.world.cinema.stats.historyDownloads,0);
 assert.equal(wl.diagnostics().failures.length,0);
 console.log(JSON.stringify({release,mode,oldMaps:logs[0].maps,newMaps:logs[1].maps,interrupted:observed.map(x=>x.value.details.stage),cinema:wl.world.recovery.cinema}));
}


// A world with only a CPU mirror and immutable mesh samples needs no
// automatic readback, no stale selection or generic 'data lost' warning.
{
 const {wl,devices,logs,warnings}=await open('mirror');
 const lineage=wl.world.lineage;
 lineage.add({id:'sample',source:'fixture',views:[{kind:'text',key:'title'}]});
 lineage.focus('sample');
 const fixed=await wl.world.compute.read('statics');
 assert(fixed.some(x=>x!==0));
 for(let i=1;i<=5;i++){
   await wl.step(1);
   devices.at(-1).lost.resolve({reason:'unknown',message:'loss '+i});await flush();
   assert.equal(wl.trap,null);
   assert.equal(wl.recovered,i);
   const status=wl.world.recovery;
   assert.equal(status.partial,false);
   assert.equal(status.cpu[0].name,'shadow');
   assert.deepEqual([...status.immutable],['statics']);
   assert.equal(wl.world.lineage.focused,'sample');
   assert.equal(wl.world.lineage.resolve({kind:'text',key:'title'}),'sample');
   assert.equal(wl.state('mirror.steps'),i);
   assert.deepEqual(logs.at(-1).maps,[]);
   assert.equal((await wl.world.compute.read('shadow'))[0],i);
   assert.deepEqual(Buffer.from((await wl.world.compute.read('statics')).buffer),Buffer.from(fixed.buffer));
   assert(wl.frame(0));
   status.cpu.length=0;
   assert.equal(wl.world.recovery.cpu.length,1);
 }
 assert(!warnings.includes('W_GPU_STATE_RESET'));
 const history=wl.diagnostics().recoveries;
 assert.equal(history.length,4);
 assert(history[0].time<history.at(-1).time);
 console.log(JSON.stringify({entry:'mirror',recovered:wl.recovered,retained:history.length,status:wl.world.recovery}));
}

// The second snapshot waits for a declaration-driven tick download. Neither
// the abandoned transfer nor its dependent save may commit to the replacement.
for(const mode of ['loss','rejection','restart']){
 const {wl,devices,logs,blocked}=await open('joint');
 const key=k=>{for(const action of [1,0])wl.push('key',wl.prog.meta.keys[k],action);};
 const write=n=>wl.world.compute.write('cells',[n]);
 const read=()=>wl.state('joint.sampled');
 write(23);key('KeyS');await wl.step(1);assert.equal(read(),23);
 const old=wl.world;blocked.active=true;
 write(91);key('KeyS');const step=wl.step(2),pending=old.snapshot();
 await blocked.reached.promise;
 if(mode==='restart')await wl.restart();
 else devices[0].lost.resolve({reason:'unknown',message:'lost during tick'});
 await flush();
 assert.equal((await step).code,'E_GPU_NOT_READY');
 assert.equal((await pending).code,'E_GPU_NOT_READY');
 assert.deepEqual(logs[1].maps,[]);
 const status=wl.world.recovery;
 if(mode==='restart'){
   assert.equal(status,null);assert.equal(read(),-1);
 }else{
   assert.equal(status.pending,'readback+checkpoint');assert.equal(status.snapshotsInterrupted,1);
   assert.equal(status.checkpoint,'available');assert.equal(read(),23);
 }
 write(51);await wl.step(1);assert.equal(read(),51);
 if(mode==='rejection')blocked.hold.reject(Error('late dispatch'));else blocked.hold.resolve();
 await flush();assert.equal(read(),51);
 if(mode!=='restart'){
   key('KeyL');await wl.step(1);assert.equal(read(),23);
   assert.equal((await wl.world.compute.read('cells'))[0],23);
 }else assert.equal((await wl.world.snapshot()).checkpoint,undefined);
 assert.equal(wl.trap,null);
 console.log(JSON.stringify({entry:'joint',mode,late:91,preserved:51,after:read()}));
}
