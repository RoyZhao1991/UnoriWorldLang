import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {pageFor,pseudo,run,flush} from './harness.mjs';

// Reproduce the remaining CPU bugs with the historical trial from prepare.mjs.
// The live test always uses current sources when no directory is supplied.
const historical=process.argv[2];
let build=pageFor;
if(historical){
  const {compile}=await import(pathToFileURL(resolve(historical,'base/src/compile.mjs')));
  const {webPage}=await import(pathToFileURL(resolve(historical,'trial/src/web.mjs')));
  build=name=>webPage(compile(fileURLToPath(new URL(name,import.meta.url)),{portable:true}));
}

// Virtual time. Keep a real .wl tick counter, independent world CPU ticks,
// GPU dispatch counts, keyboard input, HUD commands and RAF ownership.
const playback=build('hold.wl');
for(const mode of historical?['manual','auto']:['manual','auto','stop','start','restart','paused']){
  const manual=['manual','start','restart','paused'].includes(mode);
  const callbacks=new Map(),keys=[],warnings=[];
  const waiting=Promise.withResolvers(),block=Promise.withResolvers();
  let state,now=0,id=0;
  function expose(e){
    state=e;
    const {ctx,sim,el}=e;
    ctx.console={...console,warn(...xs){warnings.push(xs[0]);}};ctx.performance.now=()=>now;
    ctx.addEventListener=(name,f)=>{if(name==='keydown')keys.push(f);};
    ctx.requestAnimationFrame=fn=>{callbacks.set(++id,fn);return id;};
    ctx.cancelAnimationFrame=n=>callbacks.delete(n);
    const original=sim.gpu.requestAdapter;
    let first=true;
    sim.gpu.requestAdapter=async(...args)=>{
      if(first){first=false;return original(...args);}
      const d=pseudo();
      d.device.limits=sim.device.limits;el.gpu.getContext=()=>d.context;
      const make=d.device.createComputePipelineAsync;
      d.device.createComputePipelineAsync=async desc=>{
        const value=await make(desc);
        waiting.resolve();await block.promise;
        return value;
      };
      return d.gpu.requestAdapter(...args);
    };
  }
  async function animate(delta){
    now+=delta;
    for(const [key,f] of [...callbacks]){callbacks.delete(key);await f(now);}
  }
  await run(playback,{expose,manual});
  const {el,user:{wl},events,sim}=state;
  const views=()=>events.filter(k=>k==='view').length;
  function status(){
    return [wl.state('hold.steps'),wl.state('hold.clicks'),views(),el.hud.children.at(-1)?.textContent,wl.trap];
  }
  const initial=[0,0,1,'waiting',null];
  assert.deepEqual(status(),initial);
  if(mode==='paused')wl.world.pause();
  let restart;
  if(mode==='restart')restart=wl.restart();
  else sim.lost.resolve({reason:'unknown',message:'device interrupted'});
  await waiting.promise;
  assert(!wl.renderer.alive&&!wl.world);
  assert.equal(keys.length,1);
  for(const f of keys)f({code:'KeyR',preventDefault(){}});
  if(mode==='start')wl.start();
  if(mode==='stop')wl.stop();
  await animate(50);await animate(55);
  if(mode==='manual'||mode==='restart'){
    const s=wl.step(2);
    if(!historical){
      assert.equal(s.code,'E_GPU_NOT_READY');assert.equal(s.details.remaining,2);
    }
    assert.equal(wl.frame(0),false);
    if(!historical){
      assert.equal((await wl.pixels()).code,'E_GPU_NOT_READY');
      assert.equal(warnings.filter(x=>x==='E_GPU_NOT_READY').length,2);
      assert.equal(wl.diagnostics().failures.at(-1).details.stage,'pixels');
    }
  }
  const gap=historical?(manual?[2,1,2,'received',null]:[6,1,1,'waiting',null]):initial;
  assert.deepEqual(status(),gap);
  block.resolve();await restart;await flush();
  assert.deepEqual(status(),gap);
  assert.equal(wl.world.paused,mode==='paused');
  if(mode==='paused')wl.world.resume();
  if(mode==='auto'||mode==='start')await animate(20);
  else{await wl.step(1);wl.frame(0);}
  assert.deepEqual(status(),[gap[0]+1,1,gap[2]+1,'received',null]);
  assert.equal(wl.world.metrics().ticks,1);
  assert.equal(wl.world.metrics().compute.dispatches,1);
  assert.equal(callbacks.size,mode==='auto'||mode==='start'?1:0);
  assert(wl.renderer.alive);
}

// Delay or reject a pending map. Tag the fake readback buffer by device
// index to test the owner of a CPU write, without simulating GPU arithmetic.
const readback=build('pending.wl');
for(const stage of ['tick','start'])for(const finish of ['success','reject']){
  const devices=[],commits=[];
  const waiting=Promise.withResolvers(),block=Promise.withResolvers();
  let state;
  function expose(e){
    state=e;
    const {ctx,sim,el}=e;
    ctx.GPUMapMode={READ:1};
    const original=sim.gpu.requestAdapter;
    sim.gpu.requestAdapter=async(...args)=>{
      const n=devices.length,d=n?pseudo():sim;
      d.device.limits=sim.device.limits;
      devices.push(d);el.gpu.getContext=()=>d.context;
      const create=d.device.createBuffer;
      d.device.createBuffer=desc=>{
        const buf=create(desc);
        if(desc.label==='readback'){
          let read=0;
          buf.mapAsync=async()=>{
            const first=read++===0;
            if((n===1&&first&&stage==='start')||(n===0&&!first&&stage==='tick')){
              waiting.resolve();await block.promise;
            }
          };
          buf.getMappedRange=()=>{
            commits.push([n,read]);return Int32Array.of(100*n+read).buffer;
          };
          buf.unmap=()=>{};
        }
        return buf;
      };
      return n?d.gpu.requestAdapter(...args):original(...args);
    };
  }
  await run(readback,{expose,manual:true});
  const {wl}=state.user;
  const lose=id=>devices[id].lost.resolve({reason:'unknown',message:'lost '+id});
  const read=key=>wl.state('pending.'+key);
  let task,result;
  if(stage==='tick')task=Promise.resolve(wl.step(3)).then(r=>{result=r;});
  else lose(0);
  await waiting.promise;lose(stage==='tick'?0:1);await flush();
  const active=stage==='tick'?1:2;
  assert.equal(wl.renderer.device,devices[active].device);
  assert.equal(read('started'),active*100+1);
  if(stage==='tick'&&!historical){
    assert.equal(result.code,'E_GPU_NOT_READY');
    assert.equal(result.details.remaining,2);assert.equal(read('steps'),1);
  }
  const before=[...commits];
  if(finish==='success')block.resolve();else block.reject(Error('retired readback'));
  await task;await flush();
  assert.equal(wl.renderer.device,devices[active].device);
  const stale=historical&&stage==='start'&&finish==='success';
  assert.equal(read('started'),stale?101:active*100+1);assert.equal(read('sampled'),-1);
  if(stale)before.push([1,1]);
  assert.deepEqual(commits,before);assert.equal(wl.trap,null);
}
