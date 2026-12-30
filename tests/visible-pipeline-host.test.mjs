// Execute the generated page and Wasm, including the real automatic loop.
// The browser and GPU are stand-ins. Command equality cannot certify pixels.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {mem,src} from './util.mjs';
import {pseudo,run,flush} from './optimization-24h/device-resume/harness.mjs';
import {summarise} from './optimization-24h/first-visible/lab/pseudo.mjs';

const fixture=new URL('./optimization-24h/first-visible/synth.wl',import.meta.url);
const route=[146,10,...Array.from({length:25},(_,i)=>(24-i)*6),148];

// A prefix of the original module changes the fake driver's descriptor
// hash. Check both entry points before comparing the commands using the
// full module ID. Keep an independent count for every physical handle.
function observe(sim,webkit,control){
  const device=sim.device,module=device.createShaderModule,issue=device.createRenderPipelineAsync;
  if(control.alignment){
    device.limits.minUniformBufferOffsetAlignment=control.alignment;
    const bind=device.createBindGroup,write=device.queue.writeBuffer;
    const selectors=new Map(),buffers=new WeakMap();
    device.createBindGroup=d=>{
      const group=bind(d);
      if(d.entries.length===1&&d.entries[0].binding===1&&d.entries[0].resource.size===16){
        const {buffer,offset}=d.entries[0].resource;
        assert.equal(offset%control.alignment,0);
        assert(offset>=0&&offset+16<=buffer.size);
        selectors.set(group.group,[buffer,offset]);
      }
      return group;
    };
    device.queue.writeBuffer=(b,off,src,...rest)=>{
      if([...selectors.values()].some(([buffer])=>buffer===b)){
        assert.equal(off,0);
        assert.equal(b.size,src.byteLength);
        buffers.set(b,Array.from(src));
      }
      return write(b,off,src,...rest);
    };
    sim.select=g=>{
      const [buffer,offset]=selectors.get(g.group);
      return buffers.get(buffer)[offset/4];
    };
  }
  const roots=[],sources=new WeakMap();
  device.createShaderModule=d=>{
    const handle=module(d);
    const root=roots.find(r=>r.code.startsWith(d.code))??{code:d.code,handle};
    if(root.handle===handle)roots.push(root);
    sources.set(handle,{code:d.code,root:root.handle,uses:0});
    if(control.badShader)handle.getCompilationInfo=async()=>({
      messages:[{type:'error',lineNum:1,message:'broken full module'}]
    });
    return handle;
  };
  device.createRenderPipelineAsync=async d=>{
    for(const handle of new Set([d.vertex.module,d.fragment?.module].filter(Boolean))){
      const source=sources.get(handle);
      if(webkit)assert(++source.uses<=8);
    }
    function stage(s){
      if(!s)return s;
      const {code,root}=sources.get(s.module);
      assert(code.includes('fn '+s.entryPoint+'('),s.entryPoint);
      return {...s,module:root};
    }
    const result=await issue({...d,vertex:stage(d.vertex),fragment:stage(d.fragment)});
    if(control.rejectFamily&&d.fragment?.entryPoint.startsWith('wl_mirror_'))throw Error('switch refused');
    if(sim.frames.length&&control.block)await control.block.promise;
    return result;
  };
}

async function open(page,{visible=true,webkit=true,manual=false,adaptive=false,control={}}={}){
  const devices=[],raf=new Map(),listeners=new Map();
  let now=0,next=0,state;
  await run(page,{manual,expose(env){
    state=env;
    const {ctx,sim,el}=env;
    if(!adaptive&&!manual)ctx.location.search+='&size=1920x1080&quality=native';
    if(visible)ctx.location.search+='&pipelines=visible';
    if(!webkit)ctx.navigator.userAgent='AppleWebKit/537.36 Chrome/159';
    ctx.performance.now=()=>now;
    ctx.console={...console,error(){},warn(){}};
    ctx.requestAnimationFrame=f=>{raf.set(++next,f);return next;};
    ctx.cancelAnimationFrame=id=>raf.delete(id);
    ctx.addEventListener=ctx.document.addEventListener=(name,f)=>{
      if(!listeners.has(name))listeners.set(name,[]);
      listeners.get(name).push(f);
    };
    const initial=sim.gpu.requestAdapter;
    sim.gpu.requestAdapter=(...args)=>{
      const d=devices.length?pseudo():sim;
      d.device.limits=sim.device.limits;
      el.gpu.getContext=()=>d.context;
      devices.push(d);
      observe(d,webkit,control);
      return (d===sim?initial:d.gpu.requestAdapter)(...args);
    };
  }});
  const {user:{wl},ctx}=state;
  function frame(scroll){
    assert.equal(raf.size,1);
    wl.io.write({scroll});
    const [id,fn]=raf.entries().next().value;
    raf.delete(id);
    return fn(now+=1000/60);
  }
  function hidden(value){
    ctx.document.hidden=value;
    for(const f of listeners.get('visibilitychange'))f({type:'visibilitychange'});
  }
  return {...state,devices,wl,frame,hidden,raf};
}

async function traverse(page,meta,webkit,visible){
  const {sim,el,events,frame,wl}=await open(page,{visible,webkit});
  assert.equal(events.length,1,'initial view must run once');
  assert.equal(sim.frames.length,1);
  assert.equal(sim.calls.length,visible?19:161);
  const state=[];
  for(const scroll of route){
    await frame(scroll);
    assert(el.trap.hidden,el.trapmsg.textContent);
    if(wl.hash)state.push(wl.hash());
  }
  assert.equal(events.length,1+route.length);
  assert.equal(sim.frames.length,1+route.length);
  const used=new Set();
  for(const frame of sim.frames)for(const pass of frame.ops.flat(2))
    for(const op of pass.ops??[])if(op[0]==='pipeline')used.add(op[3]);
  for(const m of meta.materials){
    assert(used.has(m.entry.fs)&&used.has(m.entry.mf),'both views must visit every material');
  }
  const {requests,pipelineSet,submissions}=summarise(sim);
  assert.equal(requests,161);
  return {state,pipelineSet,commands:submissions.map(({encoded,uploads,draws})=>({encoded,uploads,draws}))};
}

async function lifecycle(page){
  // Hidden and adaptive hosts cannot be allowed to draw an incomplete
  // frame. Manual and adaptive playback retain full startup validation.
  for(const options of [{manual:true},{adaptive:true}]){
    const {sim}=await open(page,options);
    assert.equal(sim.calls.length,161);
  }
  await assert.rejects(open(page,{control:{badShader:true}}),/WGSL: broken full module/);

  const control={block:Promise.withResolvers()};
  const p=await open(page,{control}),pending=p.frame(146);
  await flush();
  assert(p.sim.calls.length>19);
  assert.equal(p.sim.frames.length,1);
  p.hidden(true);p.hidden(false);
  assert.equal(p.raf.size,0);
  control.block.resolve();
  await pending;
  assert.equal(p.sim.frames.length,1,'a cancelled callback must not draw');
  const issued=p.sim.calls.length;
  await p.frame(146);
  assert.equal(p.sim.calls.length,issued,'resume reuses the completed variants');
  assert.equal(p.sim.frames.length,2);

  const cold={block:Promise.withResolvers()};
  const q=await open(page,{control:cold}),failed=q.frame(146);
  await flush();
  cold.block.reject(Error('deferred pipeline failed'));
  await failed;
  assert.match(q.el.trapmsg.textContent,/deferred pipeline failed/);
  assert.equal(q.sim.frames.length,1,'never substitute another material on failure');
  assert(q.wl.diagnostics().failures.length);

  const loss={block:Promise.withResolvers()};
  const r=await open(page,{control:loss}),old=r.frame(146);
  await flush();
  r.sim.lost.resolve({reason:'unknown',message:'lost while awaiting a material'});
  await flush();
  assert.equal(r.devices.length,2);
  assert.equal(r.devices[1].calls.length,161,'recover without deferral');
  await r.frame(146);
  assert.equal(r.devices[1].frames.length,1);
  loss.block.reject(Error('late failure from the retired device'));
  await old;
  assert.equal(r.sim.frames.length,1);
  assert(r.el.trap.hidden);
  assert.equal(r.raf.size,1);
}

async function aliases(release,opt){
  // Both owners are initially outside the two frusta. Only the first
  // amber alias is visible in the mirror. Later, discover the indigo
  // group through its alias before visiting either original owner.
  const amber='0.9,0.5,0.1',indigo='0.1,0.1,0.7';
  const objects=[['Amber',amber,80],['Indigo',indigo,56],
    ['Gold',amber,-1.5],['Sunny',amber,1.5,4.2],['Night',indigo,28]];
  const program=`use s from "std/stock"
input scroll:f32=0.0
${objects.map(([name,c])=>'material '+name+' {surface(f){return Surface{normal:f.normal,albedo:vec3('+c+')}}}').join('\n')}
world {
${objects.map(([name,,x,y=1])=>'place s.Block with '+name+' at translate(vec3('+x.toFixed(1)+','+y.toFixed(1)+',0.0))').join('\n')}
}
on view(_a) {
 camera {eye:vec3(scroll,2.0,6.0),look:vec3(scroll,1.0,0.0)}
 sun {dir:vec3(0.3,0.9,0.2),color:vec3(1.0)}
 reflection {height:0.0}
}`;
  const c=compile(mem,{...src(program),portable:true,release,opt});
  const {materials,batches,lodLevels,layout}=c.meta;
  const id=name=>materials.findIndex(m=>m.name===name);
  for(const [alias,owner] of [['Gold','Amber'],['Sunny','Amber'],['Night','Indigo']])
    assert.equal(materials[id(alias)].surfaceOf,opt?id(owner):undefined);
  const {sim,instances,frame,el}=await open(webPage(c));
  const counts=new Int32Array(instances[0].exports.memory.buffer,layout.count.addr,layout.count.words);
  function visible(view){
    const result=[];
    for(const [i,b] of batches.entries()){
      const start=(view*batches.length+i)*lodLevels;
      if(counts.subarray(start,start+lodLevels).some(Boolean))result.push(materials[b.mat].name);
    }
    return result.sort();
  }
  assert.deepEqual(visible(0),['Gold','Sunny']);
  assert.deepEqual(visible(4),['Gold']);
  const requested=entry=>sim.calls.filter(p=>p.fragment===entry).length;
  const a=materials[id('Amber')].entry,b=materials[id('Indigo')].entry;
  for(const entry of [a.fs,a.mf])assert.equal(requested(entry),opt?1:0);
  for(const entry of [b.fs,b.mf])assert.equal(requested(entry),0);
  const ops=f=>f.ops.flat(2).flatMap(pass=>pass.ops??[]);
  if(opt){
    const main=ops(sim.frames[0]).filter(op=>op[0]==='pipeline'&&op[3]===a.fs);
    assert.equal(main.length,1,'adjacent aliases must bind the same pipeline once');
  }
  const initial=sim.calls.length;
  await frame(28);
  assert.deepEqual(visible(0),['Night']);
  assert.equal(sim.calls.length,initial+2);
  if(opt)for(const entry of [b.fs,b.mf])assert.equal(requested(entry),1);
  for(const x of [56,80,0,28])await frame(x);
  assert(el.trap.hidden,el.trapmsg.textContent);
  assert.equal(sim.frames.length,6);
  if(opt)assert.equal(sim.calls.length,initial+2,'returning to an owner must not recompile');
  // Compare exact draw arguments in every pass against the unshared build.
  return structuredClone(sim.frames.map(f=>({
    draws:f.ops.flat(2).map(p=>p.ops?.filter(op=>op[0]==='drawIndexed'||op[0]==='draw')),
    uploads:f.uploads
  })));
}

// Compare the logical entry and range at every indexed draw. A change in
// material does not imply a change of pipeline, or vice versa.
function indexed(sim){
  return sim.frames.map(f=>Array.from(f.ops.flat(2),pass=>{
    let entry,choice;
    const draws=[];
    for(const op of pass.ops??[]){
      if(op[0]==='pipeline')entry=op[3];
      if(op[0]==='group'&&op[1]===2)choice=op[2];
      if(op[0]==='drawIndexed'){
        const name=entry?.startsWith('wl_mirror_')?'mf_'+sim.select(choice):entry;
        draws.push([name,...op.slice(1)]);
      }
    }
    return draws;
  }));
}

async function packedMirrors(page){
  const normal=await open(page,{visible:false});
  const packed=await open(page,{visible:false,control:{alignment:256}});
  const chromium=await open(page,{visible:false,webkit:false,control:{alignment:256}});
  const unknown=await open(page,{visible:false,control:{alignment:3}});
  const retry=await open(page,{visible:false,control:{alignment:256,rejectFamily:true}});
  assert.deepEqual(retry.devices.map(d=>d.calls.length),[96,161]);
  assert.deepEqual(retry.devices.map(d=>d.frames.length),[0,1]);
  assert.equal(retry.events.length,1);
  assert.deepEqual(indexed(retry.devices[1]),indexed(normal.sim));
  for(const ref of [normal,chromium,unknown])assert.equal(ref.sim.calls.length,161);
  assert.equal(packed.sim.calls.length,96);
  for(const scroll of route){
    await normal.frame(scroll);
    await packed.frame(scroll);
    assert.equal(packed.sim.calls.length,96,'turns and revisits must never compile');
  }
  assert.deepEqual(indexed(packed.sim),indexed(normal.sim));
  packed.sim.lost.resolve({reason:'unknown',message:'lost after a grouped draw'});
  await flush();
  assert.equal(packed.devices.length,2);
  assert.equal(packed.devices[1].calls.length,96);
  await packed.frame(route[0]);
  assert(indexed(packed.devices[1]).length);
}

async function verify(){
  for(const release of [false,true]){
    assert.deepEqual(await aliases(release,true),await aliases(release,false));
    const c=compile(fileURLToPath(fixture),{portable:true,release});
    assert.equal(c.diags.errors.length,0,c.diags.render());
    assert(c.streaming().parts.length>0);
    const page=webPage(c);
    await packedMirrors(page);
    for(const webkit of [false,true]){
      const eager=await traverse(page,c.meta,webkit,false);
      const visible=await traverse(page,c.meta,webkit,true);
      assert.deepEqual(visible,eager);
    }
    if(!release){
      const {wl}=await open(page);
      assert.throws(()=>wl.step(1),/manual=1/);
      assert.throws(()=>wl.frame(0),/manual=1/);
      await assert.rejects(wl.pixels(),/manual=1/);
    }else{
      await lifecycle(page);
      // No progressive geometry pass is available to supply the first
      // count table. Requesting it must still execute the view only once.
      const inline=await open(webPage({...c,streaming:null}));
      assert.equal(inline.events.length,1);
      assert.equal(inline.sim.calls.length,19);
      assert.equal(inline.sim.frames.length,1);
      await inline.frame(146);
      assert.equal(inline.events.length,2);
      assert.equal(inline.sim.frames.length,2);
    }
  }
}

if(process.argv[2]==='--verify-visible')await verify();
else test('visible pipeline scheduling preserves generated frames, failure and recovery boundaries',()=>{
  const env={...process.env};
  delete env.NODE_TEST_CONTEXT;
  execFileSync(process.execPath,['--experimental-vm-modules','--unhandled-rejections=strict',
    fileURLToPath(import.meta.url),'--verify-visible'],{env,stdio:['ignore','inherit','inherit']});
});
