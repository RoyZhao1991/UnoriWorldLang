// Start from a real .wl build and interrupt individual browser operations.
// Run with --experimental-vm-modules --unhandled-rejections=strict.
import assert from 'node:assert/strict';
import {pageFor,pseudo,run,turn,flush} from './harness.mjs';
const loss=id=>({reason:'unknown',message:'loss '+id});
const pages=[pageFor('late.wl'),pageFor('late.wl',true)];
const gate=()=>({enter:Promise.withResolvers(),leave:Promise.withResolvers()});
async function session(inject,{release=false,manual=true,trace=true}={}){
  let state;
  const devices=[],disposed=[],config=[],logs=[],writes=[];
  function expose(env){
    state=env;
    const {ctx,el,sim}=env;
    ctx.console={...console,warn(){},error(...args){logs.push(args.map(String).join(' '));}};
    const get=sim.gpu.requestAdapter;
    el.gpu.getContext=()=>sim.context;
    const configure=sim.context.configure;
    sim.context.configure=d=>{config.push(devices.findIndex(x=>x.device===d.device));return configure(d);};
    sim.gpu.requestAdapter=async(...args)=>{
      const id=devices.length;
      if(id>10)throw Error('recursive recovery');
      const d=id?pseudo():sim;
      d.device.limits=sim.device.limits;
      const destroy=d.device.destroy;
      disposed[id]=0;
      d.device.destroy=()=>{disposed[id]++;return destroy();};
      const write=d.device.queue.submit;
      d.device.queue.submit=ops=>{writes.push(id);return write(ops);};
      devices.push(d);
      const adapter=await (id?d.gpu.requestAdapter(...args):get(...args));
      if(id)await inject?.(id,d,adapter,env);
      return adapter;
    };
  }
  await run(pages[Number(release)],{trace,manual,expose});
  const {user:{wl},el}=state;
  function snapshot(){
    const diagnostics=structuredClone(wl.diagnostics?.());
    // Pipeline records remain in diagnostics even for a retired device.
    // Only a top-level failure should stop interaction or show the trap.
    return {opens:devices.length,lost:wl.lost,recovered:wl.recovered,
      owner:devices.findIndex(d=>d.device===wl.renderer?.device),alive:wl.renderer?.alive,
      trap:el.trap.hidden?null:el.trapmsg.textContent,errors:diagnostics?.failures.filter(x=>!x.error),
      config:[...config],disposed:[...disposed],writes:[...writes],logs:[...logs],
      mem:state.instances.findIndex(x=>x.exports.memory===wl.prog?.mem),phase:diagnostics?.devices?.at(-1)?.capabilities?.phase};
  }
  return {...state,wl,devices,snapshot,lose:id=>devices[id].lost.resolve(loss(id))};
}
const failures={
  adapter(){throw Error('adapter failure');},
  device(d,a){a.requestDevice=async()=>{throw Error('request failure');};},
  alreadyLost(d){d.lost.resolve(loss(1));},
  configure(d,a,e){
    const base=e.sim.context.configure;
    e.sim.context.configure=()=>{e.sim.context.configure=base;throw Error('configure failure');};
  },
  buffer(d){d.device.createBuffer=()=>{throw Error('buffer failure');};},
  texture(d){
    const original=d.device.createTexture;
    d.device.createTexture=desc=>{if(d.calls.length)throw Error('texture failure');return original(desc);};
  },
  shader(d){
    const create=d.device.createShaderModule;
    d.device.createShaderModule=desc=>({...create(desc),async getCompilationInfo(){
      await turn();return {messages:[{type:'error',lineNum:1,message:'compile failure'}]};
    }});
  },
  render(d){d.device.createRenderPipelineAsync=async()=>{throw Error('render failure');};},
  compute(d){d.device.createComputePipelineAsync=async()=>{throw Error('compute failure');};}
};
const codes={adapter:'E_GPU_ADAPTER',device:'E_GPU_DEVICE',alreadyLost:'E_GPU_LOST'};
const cases=[...Object.keys(failures),'shader+render','shader+buffer','shader+texture','shader+render+texture','render+texture'];
for(const release of [false,true])for(const name of cases){
  const {wl,el,lose,snapshot}=await session((id,...args)=>{
    if(id===1)for(const step of name.split('+'))failures[step](...args);
  },{release,manual:false});
  lose(0);await flush();await flush();
  const failed=snapshot();
  assert.equal(failed.opens,2);
  if(!release)assert.deepEqual([failed.lost,failed.recovered,failed.alive],[1,0,false]);
  assert.equal(failed.errors.length,1);
  const [cause]=failed.errors;
  assert.equal(cause.message,failed.trap);
  assert.equal(failed.logs.length,1);assert(failed.logs[0].includes(failed.trap));
  if(codes[name]){
    assert.equal(cause.code,codes[name]);assert.equal(cause.details.lost.message,'loss 0');
    assert.equal(cause.details.phase,'recovery');
  }else assert.equal(failed.disposed[1],1);
  if(name.includes('shader'))assert.match(failed.trap,/WGSL: compile failure @/);
  await el.restart.onclick();await flush();
  const resumed=snapshot();
  assert.deepEqual([resumed.opens,resumed.phase,resumed.trap],[3,'startup',null]);
  if(!release)assert.deepEqual([resumed.owner,resumed.mem,wl.frame(0)],[2,1,true]);
}

function delay(obj,key,block){
  const fn=obj[key];let once=false;
  obj[key]=async function(...args){
    const value=await fn.apply(this,args);
    if(!once){once=true;block.enter.resolve();await block.leave.promise;}
    return value;
  };
}
for(const first of ['restart','loss'])for(const stage of ['open','render','mount','wasm'])
  for(const end of ['restart','loss'])for(const fail of [false,true]){
    if(stage==='wasm'&&first==='loss'||end==='loss'&&(stage==='open'||stage==='wasm'))continue;
    const block=gate();
    const {wl,ctx,lose,snapshot}=await session((id,d,a)=>{
      if(id!==1)return;
      if(stage==='open')delay(a,'requestDevice',block);
      if(stage==='render')delay(d.device,'createRenderPipelineAsync',block);
      if(stage==='mount')delay(d.device,'createComputePipelineAsync',block);
    });
    if(stage==='wasm')delay(ctx.WebAssembly,'instantiate',block);
    const previous=first==='restart'?wl.restart():lose(0);
    await block.enter.promise;
    if(end==='restart')await wl.restart();else lose(1);
    await flush();
    const before=snapshot();
    if(fail)block.leave.reject(Error('stale failure'));else block.leave.resolve();
    await previous;await flush();
    const drawn=wl.frame(0),after=snapshot();
    assert.equal(before.phase,end==='restart'?'startup':'recovery');
    assert.equal(before.owner,stage==='wasm'?1:2);
    assert.equal(after.owner,before.owner);assert.equal(after.mem,before.mem);
    assert.equal(after.alive,true);assert.equal(after.recovered,Number(end==='loss'));
    assert.equal(after.lost,Number(first==='loss')+Number(end==='loss'));
    assert.equal(after.trap,null);assert.deepEqual(after.errors,[]);
    assert.deepEqual(after.config,before.config);
    assert.equal(after.writes.at(-1),before.owner);assert.equal(drawn,true);
    assert.equal(after.disposed[0],1);
    if(stage!=='wasm')assert.equal(after.disposed[1],stage==='open'&&fail?0:1);
  }

for(const stage of ['createRenderer','mountWorld','firstSubmit']){
  const holds=[];let storm=true;
  const {wl,el,snapshot,lose,devices}=await session((id,d)=>{
    if(!storm||id>6||stage==='firstSubmit')return;
    const key=stage==='createRenderer'?'createRenderPipelineAsync':'createComputePipelineAsync';
    const fn=d.device[key];let first=true;
    d.device[key]=async function(...args){
      const result=await fn.apply(this,args);
      if(first){
        first=false;
        const block=Promise.withResolvers();holds.push(block);
        d.lost.resolve(loss(id));await block.promise;
      }
      return result;
    };
  });
  lose(0);await flush();
  if(stage==='firstSubmit')for(let id=1;id<=6&&id<devices.length;id++){lose(id);await flush();}
  const before=snapshot();
  storm=false;
  for(const [i,h] of holds.entries())if(i%2)h.reject(Error('stale failure'));else h.resolve();
  await flush();
  const after=snapshot();
  assert.deepEqual([before.opens,before.lost,before.recovered],[4,4,stage==='firstSubmit'?3:0]);
  assert.deepEqual(before.disposed,[1,1,1,1]);assert.equal(before.errors.length,1);
  const [error]=before.errors;
  const {phase,lost,attempts,limit}=error.details;
  assert.deepEqual([error.code,error.details.stage,phase,lost.message,attempts,limit],['E_GPU_LOST',stage,'recovery','loss 3',3,3]);
  assert.equal(error.message,before.trap);
  assert.equal(after.trap,before.trap);assert.equal(after.owner,before.owner);
  assert.deepEqual(after.errors,before.errors);
  await el.restart.onclick();await flush();
  const drawn=wl.frame(0),resumed=snapshot();
  assert.deepEqual([resumed.opens,resumed.owner,resumed.trap,drawn],[5,4,null,true]);
  assert.deepEqual(resumed.writes,[0,4]);
}
for(const reset of ['submit','restart']){
  const {wl,snapshot,lose}=await session();
  for(let i=0;i<3;i++){lose(i);await flush();}
  if(reset==='submit')assert.equal(wl.frame(0),true);else await wl.restart();
  const next=reset==='submit'?3:4;
  for(let i=0;i<3;i++){lose(next+i);await flush();}
  const drawn=wl.frame(0),after=snapshot();
  assert.deepEqual([after.opens,after.owner,after.lost,after.recovered,after.trap,drawn],[next+4,next+3,6,6,null,true]);
  assert.deepEqual(after.errors,[]);
}
for(const trace of [true,false])for(const mode of ['ui','api']){
  const {wl,el,snapshot}=await session((id,d,a)=>failures.device(d,a),{trace});
  if(mode==='api')await assert.rejects(wl.restart(),{code:'E_GPU_DEVICE'});else el.restart.onclick();
  await flush();
  const failed=snapshot();
  assert.deepEqual([failed.opens,failed.lost,failed.recovered,failed.alive,failed.trap],[2,0,0,false,'request failure']);
  if(trace){assert.equal(failed.errors.length,1);assert.equal(failed.errors[0].details.phase,'startup');}
}
