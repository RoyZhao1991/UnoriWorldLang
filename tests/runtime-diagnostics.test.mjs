import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeDiagnostics} from '../runtime/diagnostics.js';
import {gpuPrograms} from '../runtime/programs.js';

function scenario(){
  let time=5;
  const step=dt=>time+=dt;
  const trace=runtimeDiagnostics(()=>time);
  const meta={materials:[{name:'合金',entry:{vs:'v',sh:'depth',fs:'color'}},{entry:{vs:'v',sh:'depth',mf:'mirror'}}]};
  const probe=trace.connect({backend:'webgpu'},meta);
  return {trace,probe,step};
}

test('a mirror family keeps every source entry and tracks selector storage',()=>{
  const d=runtimeDiagnostics(()=>0);
  const probe=d.connect({}, {materials:['a','b'].map((name,i)=>({name,entry:{mf:'mf_'+i}}))});
  probe.mirrorGroup('wl_mirror_0',[0,1]);
  probe.pipeline({fragment:{module:{},entryPoint:'wl_mirror_0'}},'render',true)(Error('bad mirror'));
  const doc=d.report(null,{mirrorSelectorBytes:512});
  const [item]=doc.devices[0].pipelines;
  assert.equal(item.pass,'mirror');
  assert.deepEqual(item.materials.map(m=>[m.id,m.name,m.source]),[[0,'a','mf_0'],[1,'b','mf_1']]);
  assert.equal(doc.devices[0].counts.mirror.failures,1);
  assert.equal(doc.memory.gpuTrackedBytes,512);
});

test('diagnostics follow physical shader rotations, entry identity and original compiler errors',async()=>{
  const {trace,probe,step}=scenario();
  const msg={type:'error',message:'original compile diagnostic',lineNum:12,linePos:5,offset:213,length:8};
  const fault=Error('pipeline failed');
  const calls=[];
  const dev={createShaderModule:d=>{
    step(2);
    return {getCompilationInfo:async()=>{step(3);return {messages:[msg]};}};
  },createRenderPipelineAsync:async d=>{
    calls.push(d);step(7);
    if(d.fragment.entryPoint==='mirror')throw fault;
    return {};
  }};
  const library=gpuPrograms(dev,{trace:probe,limit:1});
  const module=library.createShaderModule({code:'shader',label:'surface'});
  assert.equal((await library.compilationInfo(module)).messages[0],msg);
  const pipeline=entryPoint=>library.createRenderPipelineAsync({vertex:{module,entryPoint:'v'},fragment:{module,entryPoint}});
  await pipeline('color');
  await assert.rejects(pipeline('mirror'),e=>e===fault);
  assert.notEqual(calls[0].vertex.module,calls[1].vertex.module);
  assert.equal(calls[1].fragment.module,calls[1].vertex.module);
  const depth=library.cache('shadow');
  assert.equal(depth.has('vs'),false);
  depth.set('vs',module);
  assert.equal(depth.get('vs'),module);
  assert.equal(depth.has('vs'),true);
  const doc=trace.report(),g=doc.devices[0];
  assert.equal(g.modules[0].createMs,2);
  assert.equal(g.modules[0].infoMs,3);
  assert.deepEqual(g.modules[0].messages,[msg]);
  assert.deepEqual(g.modules.map(m=>m.origin),[1,1]);
  assert.deepEqual(g.pipelines.map(p=>[p.ms,p.pass,p.materials[0].name,p.fragment.module]),[
    [7,'surface','合金',1],[7,'mirror',null,2]]);
  assert.equal(g.counts.mirror.failures,1);
  assert.equal(g.caches.shadow.rate,.5);
  assert.equal(doc.failures[0].error.message,fault.message);
  g.pipelines[0].materials[0].name='changed';
  assert.equal(trace.report().devices[0].pipelines[0].materials[0].name,'合金');
});

test('failed synchronous calls and driver diagnostics stay observable without swallowing errors',async()=>{
  const {trace,probe}=scenario(),bad=new Error('driver declined');
  const fail=()=>{throw bad;};
  const dev={createShaderModule:fail,createComputePipeline:fail};
  const lib=gpuPrograms(dev,{trace:probe});
  assert.throws(()=>lib.createShaderModule({code:'bad'}),e=>e===bad);
  dev.createShaderModule=()=>({getCompilationInfo:()=>Promise.reject(bad)});
  const module=lib.createShaderModule({code:'bad'});
  await assert.rejects(lib.compilationInfo(module),e=>e===bad);
  assert.throws(()=>lib.createComputePipeline({compute:{module,entryPoint:'flow'}}),e=>e===bad);
  const {modules,pipelines}=trace.report().devices[0];
  assert.equal(modules[0].error.message,bad.message);
  assert.equal(modules[1].error.message,bad.message);
  assert.equal(pipelines[0].error.message,bad.message);
  assert.equal(lib.report().pending,0);
});

test('invalid GPU clock pairs cannot inflate frame tails, legal zero and high unsigned timestamps survive',()=>{
  const {trace,probe}=scenario(),lib=gpuPrograms({},{trace:probe});
  for(const [start,end,want] of [
    [0n,553706311125416n,null],[100001n,0n,null],[0n,500000n,.5],[10n,10n,0],
    [(1n<<63n)-100n,(1n<<63n)+999900n,1],[0n,1000000000n,1000]
  ])assert.equal(lib.duration(new BigUint64Array([start,end]),1000),want);
  const gen=trace.report().devices[0];
  assert.equal(gen.rejectedTimestamps,2);
  assert.equal(gen.discontinuities[0].end,'553706311125416');
});

test('snapshots distinguish frame interval, CPU and GPU samples, known resources and missing values',()=>{
  const {trace,step}=scenario();
  for(let i=1;i<=100;i++)trace.frame(i,i/2);
  trace.lost({reason:'unknown',message:'gone'});
  trace.connect({phase:'recovery'},{materials:[]});
  trace.fail(Object.assign(Error('unavailable'),{code:'E_GPU_LIMIT',details:{name:'limit'}}));
  trace.programBytes(500);trace.decoded(2,3,256);
  const t=step(0);step(1);trace.texture(2,'upload',t,256);
  const r={targetBytes:128,textures:{stats:{img:{bytes:256}}},geometry:{hostBytes:66,capacity:96},gpuTimes:[3,1,2]};
  const prog={mem:{buffer:new ArrayBuffer(32)},sections:{}};
  const d=trace.report(prog,r);
  assert.equal(d.memory.gpuTrackedBytes,480);assert.equal(d.memory.cpuTrackedBytes,98);
  assert.equal(d.memory.driverBytes,null);assert.equal(d.wasmBytes,500);
  assert.equal(d.devices.at(-1).capabilities.phase,'recovery');
  assert.equal(d.losses[0].message,'gone');assert.equal(d.failures[0].details.name,'limit');
  assert.equal(d.textures[0].decode.ms,3);assert.equal(d.textures[0].upload.ms,1);
  assert.equal(d.flow.intervalMs.p95,95);assert.equal(d.flow.cpuMs.p99,49.5);
  assert.equal(d.flow.gpuMs.p50,2);assert.equal(d.flow.fps,1000/50.5);
  assert.equal(trace.report(prog,r,{metrics:()=>({gpuKnownBytes:808})}).memory.gpuTrackedBytes,808);
  assert.equal(runtimeDiagnostics().report().flow.fps,null);
});

test('startup windows use the last settlement, not the last issued request or the sum of overlaps',()=>{
  const {trace,probe,step}=scenario();
  const pipeline=async=>probe.pipeline({vertex:{module:{},entryPoint:'v'}},'render',async);
  const a=pipeline(true);          // starts at 5
  step(2);
  const b=pipeline(true);          // starts at 7
  step(3);b();                     // completes at 10
  step(6);a();                     // completes at 16
  trace.stages.firstDraw=step(1);  // starts at 17
  const c=pipeline(false);
  step(1);c();
  trace.stages.firstSubmit=step(1);
  trace.stages.firstComplete=step(4);
  assert.equal(trace.report().startup,null);
  step(1);trace.ready('gpu');
  const d=trace.report();
  assert.equal(d.devices[0].counts.render.totalMs,15);
  assert.deepEqual(d.startup,{mode:'gpu',generation:1,fromHostMs:19,
    async:{requests:2,complete:true,pending:0,failed:0,first:5,last:7,firstReturn:10,settled:16,
      returnSpreadMs:6,elapsedMs:11,issueMs:2,tailMs:9},
    sync:{requests:1,complete:true,pending:0,failed:0,first:17,last:17,firstReturn:18,settled:18,
      returnSpreadMs:0,elapsedMs:1,issueMs:0,tailMs:1},
    asyncToDrawMs:1,drawMs:2,queueWaitMs:4,completeToReadyMs:1});
  step(4);pipeline(true)();
  for(let i=0;i<5;i++)trace.connect(null,{materials:[]});
  trace.ready('skipped');
  const next=trace.report();
  assert.deepEqual(next.startup,d.startup);
  assert.equal(next.devices.length,4);
  assert.equal(next.devices[0].id,3);
  assert.equal(next.timingsMs.ready,24);
  next.startup.mode='modified';
  assert.equal(trace.report().startup.mode,'gpu');
});

test('startup distinguishes a retired device, outstanding jobs and absent GPU work',()=>{
  const {trace,probe,step}=scenario();
  const old=probe.pipeline({compute:{module:{}}},'compute',true);
  step(100);
  const current=trace.connect(null,{materials:[]});
  const now=current.pipeline({compute:{module:{}}},'compute',true);
  const bad=current.pipeline({compute:{module:{}}},'compute',false);
  step(10);bad(Error('failed preparation'));
  trace.ready('skipped');
  const d=trace.report().startup;
  assert.equal(d.generation,2);
  assert.equal(d.sync.failed,1);
  assert.equal(d.async.requests,1);
  assert.equal(d.async.pending,1);
  for(const x of [d.async.settled,d.async.elapsedMs,d.async.tailMs,d.asyncToDrawMs,d.queueWaitMs])assert.equal(x,null);
  now();old();
  assert.deepEqual(trace.report().startup,d);
  const bare=runtimeDiagnostics(()=>0);
  Object.assign(bare.stages,{firstDraw:0,firstSubmit:0,firstComplete:0});
  bare.ready('vector');
  assert.deepEqual(bare.report().startup,{mode:'vector',generation:null,async:null,sync:null,
    fromHostMs:0,asyncToDrawMs:null,drawMs:0,queueWaitMs:null,completeToReadyMs:0});
});

test('a truncated record never publishes misleading pipeline durations',()=>{
  const {trace,probe}=scenario();
  const d={compute:{module:{}}};
  for(let i=0;i<4097;i++)probe.pipeline(d,'compute',true)();
  trace.ready('gpu');
  assert.deepEqual(trace.report().startup.async,{requests:4097,complete:false});
});
