// Simulate a GPU readback that outlives the switch to another application.
// The original simulation step must complete once and must remain the
// only in-flight tick until the value has been delivered to the CPU.
import assert from 'node:assert/strict';
import {pageFor,pseudo,run,flush} from '../device-resume/harness.mjs';
const page=pageFor('pending.wl');
for(const end of ['hidden','visible','stopped','restart']){
  const callbacks=new Map(),waiting=Promise.withResolvers(),gate=Promise.withResolvers();
  let serial=0,now=0,state,reads=0;
  const listeners=new Map();
  function expose(e){
    state=e;
    const {ctx,sim}=e;
    ctx.performance={now:()=>now};
    ctx.GPUMapMode={READ:1};
    ctx.requestAnimationFrame=f=>{callbacks.set(++serial,f);return serial;};
    ctx.cancelAnimationFrame=id=>callbacks.delete(id);
    ctx.document.addEventListener=(name,fn)=>listeners.set(name,fn);
    const first=sim.gpu.requestAdapter;
    let opened=false;
    sim.gpu.requestAdapter=async(...args)=>{
      const device=opened?pseudo():sim;
      opened=true;
      e.el.gpu.getContext=()=>device.context;
      device.device.limits=sim.device.limits;
      const create=device.device.createBuffer;
      device.device.createBuffer=d=>{
        const buf=create(d);
        if(d.label==='readback'){
          buf.mapAsync=async()=>{if(++reads===2){waiting.resolve();await gate.promise;}};
          buf.getMappedRange=()=>Int32Array.of(reads*10).buffer;
          buf.unmap=()=>{};
        }
        return buf;
      };
      return device===sim?first(...args):device.gpu.requestAdapter(...args);
    };
  }
  function visibility(hidden){
    state.ctx.document.hidden=hidden;
    listeners.get('visibilitychange')({type:'visibilitychange'});
  }
  async function frame(ms){
    assert.equal(callbacks.size,1,end);
    now+=ms;
    const [[id,fn]]=callbacks;
    callbacks.delete(id);
    await fn(now);
  }
  await run(page,{expose,manual:false});
  const {wl}=state.user;
  const value=key=>wl.state('pending.'+key);
  const active=frame(19);
  await waiting.promise;
  assert.equal(value('steps'),1);
  visibility(true);
  now+=20000;
  if(end==='stopped')wl.stop();
  if(end!=='hidden')visibility(false);
  await flush();
  assert.equal(callbacks.size,0);
  if(end==='restart'){
    // The replaced device must not hold a new world hostage.
    const request=wl.restart();
    await request;
    assert.equal(callbacks.size,1);
    assert.equal(value('steps'),0);
  }
  now+=200;
  gate.resolve();
  await active;await flush();
  if(end==='hidden'){assert.equal(callbacks.size,0);visibility(false);}
  if(end==='stopped'){assert.equal(callbacks.size,0);wl.start();}
  assert.equal(callbacks.size,1);
  if(end!=='restart'){
    assert.equal(value('sampled'),20);
    assert.equal(value('steps'),1);
    await frame(17);
    assert.equal(value('steps'),2);
    assert.equal(value('sampled'),30);
  }
  assert.equal(wl.trap,null);
}
console.log('No stale frame scheduled during visibility and readback handoff.');
