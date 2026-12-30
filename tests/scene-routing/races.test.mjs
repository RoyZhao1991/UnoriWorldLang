import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {setImmediate as turn} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {player} from './player.mjs';
const root=fileURLToPath(new URL('root.wl',import.meta.url)),guest=fileURLToPath(new URL('entries/capacity.wl',import.meta.url));
const html=webPage(compile(root,{portable:true}));
const fog=webPage(compile(root,{portable:true,readFile(p){
  const s=readFileSync(p,'utf8');
  if(p!==guest)return s;
  return 'use haze from "std/volume"\n'+s.replace('on view(_alpha){','on view(_alpha){\n haze.render(haze.Region{center:vec3(0.0),size:vec3(2.0)},phase)');
}}));
async function until(ready){
  for(let i=0;i<3000;i++){if(ready())return;await turn();}
  assert.fail('unresolved ownership transition');
}
function tap(page,code){
  page.key(code);page.dispatch('keyup',{code,preventDefault(){}});
  page.wl.step(1);
}
const results=[];
for(const [limit,layers,works] of [[63,256,false],[64,256,true],[64,4,true]]){
  const page=await player(fog,{onDevice:({dev})=>{
    dev.limits.maxTextureDimension3D=limit;
    dev.limits.maxTextureArrayLayers=layers;
  }});
  const {wl,opened,nodes}=page;
  const screen=nodes.gpu,previous=wl.scenes.report();
  tap(page,'Digit1');await wl.scenes.settled();
  const info=wl.scenes.report();
  const grids=opened[0].allocations.filter(x=>x.dimension==='3d'&&x.size[0]===64);
  assert.equal(info.current,+works,JSON.stringify(info.lastError));
  assert.equal(grids.length,+works);
  if(!works){
    assert.equal(info.lastError.code,'DIMENSIONS');
    assert.equal(info.lastError.details.depth,64);
    assert.strictEqual(nodes.gpu,screen);
    assert.equal(info.device.refs,previous.device.refs);assert.equal(info.device.bytes,previous.device.bytes);
    tap(page,'Space');wl.frame(0);assert.equal(wl.io.read().localKeys,1);
  }
  results.push({limit,layers,works});
}
for(const arrival of ['pipeline','fence']){
  // Lose one shared device after the worker borrowed it. A different
  // activation must never become visible while the old frame is in flight.
  const recovery=Promise.withResolvers();
  const page=await player(html,{onDevice:({dev},i)=>{if(i===1)dev.pipelineGate=recovery.promise;}});
  const {wl,opened,nodes}=page,screen=nodes.gpu,d=opened[0];
  const late=Promise.withResolvers();
  let submitted=false;
  if(arrival==='pipeline')d.dev.pipelineGate=late.promise;
  else d.dev.queue.onSubmittedWorkDone=()=>{submitted=true;return late.promise;};
  wl.world.pause();
  tap(page,'Digit1');
  await until(()=>arrival==='pipeline'?wl.scenes.report().device?.scenes===2:submitted);
  const state=wl.hash(),io=wl.io,old=wl.world;
  d.dev.destroy();await until(()=>opened.length===2);
  assert.equal(wl.world,null);assert.equal(wl.lost,1);
  assert.equal(wl.step(2).code,'E_GPU_NOT_READY');
  assert.equal((await wl.pixels()).code,'E_GPU_NOT_READY');
  await assert.rejects(()=>old.snapshot(),/Inactive/);
  page.key('Space');
  assert.equal(wl.hash(),state);assert.equal(wl.io,io);
  recovery.resolve();await until(()=>wl.recovered===1);
  late.resolve();await wl.scenes.settled();
  assert.equal(wl.scenes.report().current,0);assert.equal(nodes.gpu,screen);
  assert.equal(wl.hash(),state);assert.equal(wl.io,io);
  assert.equal(wl.world.paused,true);
  wl.step(1);assert.equal(io.read().localKeys,1);
  assert.equal(io.read().phase,0);wl.world.resume();wl.frame(0);
  assert.ok(wl.renderer.alive);
  assert.equal(wl.scenes.report().device.scenes,1);
  assert.equal(wl.trap,null);
  results.push({arrival,lost:wl.lost,recovered:wl.recovered});
}
{
  const page=await player(html),{wl,opened}=page,d=opened[0];
  wl.world.pause();tap(page,'Digit1');await wl.scenes.settled();
  assert.equal(wl.world.paused,true);
  const first=wl.world,late=Promise.withResolvers();
  d.dev.pipelineGate=late.promise;
  const begin=d.groups.length;
  const busy=wl.restart();
  await until(()=>d.groups.length>begin);
  delete d.dev.pipelineGate;
  await wl.restart();
  const current=wl.world;
  assert.notEqual(current,first);
  late.reject(Error('stale pipeline'));await busy;await turn();
  assert.equal(current,wl.world);assert.equal(wl.trap,null);
  assert.equal(opened.length,1);assert.equal(wl.scenes.report().device.scenes,1);
  assert.equal(wl.scenes.report().current,1);
  wl.frame(0);tap(page,'Digit0');await wl.scenes.settled();
  assert.equal(wl.scenes.report().current,0);
  results.push({restarts:2,devices:opened.length});
}
{
  const hold=Promise.withResolvers(),page=await player(html,{onDevice:(_,i)=>i===1?hold.promise:undefined});
  const {wl,opened}=page;
  opened[0].dev.destroy();await until(()=>opened.length===2);
  await wl.restart();
  assert.equal(opened.length,3);
  const active=wl.renderer;
  hold.resolve();await until(()=>opened[1].counts.destroy===1);
  assert.equal(active,wl.renderer);assert.equal(active.device,opened[2].dev);
  assert.equal(wl.scenes.report().device.scenes,1);
  assert.equal(wl.trap,null);assert.ok(active.alive);
  tap(page,'Digit1');await wl.scenes.settled();
  assert.equal(wl.scenes.report().current,1);
  results.push({lateDeviceClosed:opened[1].counts.destroy});
}
for(const retire of ['switch','loss','restart','cancel','reject']){
  const page=await player(html),{wl,opened}=page,device=opened[0].dev,renderer=wl.renderer;
  const late=Promise.withResolvers();let asked=0;
  const create=device.createBuffer;
  device.createBuffer=desc=>{
    const out=create(desc);
    if(desc.usage&1)out.mapAsync=()=>{asked++;return late.promise;};
    return out;
  };
  const pixels=[wl.pixels(),renderer.readback(0),renderer.readback(0,true)];
  await until(()=>asked===3);
  device.createBuffer=create;
  if(retire==='switch'||retire==='reject'){
    if(retire==='reject')device.gate=Promise.resolve(Error('cannot lease'));
    tap(page,'Digit1');await wl.scenes.settled();
  }else if(retire==='loss'){
    device.destroy();await until(()=>wl.recovered===1);
  }else if(retire==='restart')await wl.restart();
  else renderer.invalidateReadback();
  // On rejection the previous owner's reads remain valid.
  if(retire==='reject')late.resolve();
  for(const result of await Promise.all(pixels)){
    if(retire==='reject')assert.equal(result.byteLength,128*72*4);
    else assert.equal(result.code,'E_GPU_NOT_READY');
  }
  if(retire==='switch')late.resolve();else late.reject(Error('retired copy'));
  await turn();
  if(retire==='reject'||retire==='cancel')assert.strictEqual(wl.renderer,renderer);
  else assert.equal((await renderer.readback(0)).code,'E_GPU_NOT_READY');
  assert.equal((await wl.pixels()).byteLength,128*72*4);
  await wl.scenes.settled();
  assert.equal(wl.scenes.report().current,+(retire==='switch'));
  assert.equal(wl.scenes.report().device.retiring,0);
  assert.equal(wl.trap,null);
  assert.equal(wl.scenes.report().device.scenes,1);
  results.push({reads:asked,retire});
}
for(const stage of ['replace','resize','late-geometry']){
  const page=await player(html),{wl,nodes,opened,context}=page,screen=nodes.gpu;
  const {world,io,renderer}=wl,d=opened[0],replace=screen.replaceWith;
  const create=d.dev.createBuffer,late=Promise.withResolvers(),fence=Promise.withResolvers();
  const old=wl.scenes.report().device;
  let waiting=false;
  if(stage==='replace')screen.replaceWith=()=>{throw Error('canvas refused publication');};
  if(stage==='resize')d.dev.pipelineGate=fence.promise;
  if(stage==='late-geometry')d.dev.createBuffer=desc=>{
    if(desc.mappedAtCreation){d.dev.gate=late.promise;waiting=true;}
    return create(desc);
  };
  const prior=d.counts.submits;
  tap(page,'Digit1');
  if(stage==='resize'){
    await until(()=>wl.scenes.report().device.scenes===2);
    context.innerWidth=144;page.dispatch('resize');assert.equal(screen.width,144);
    delete d.dev.pipelineGate;fence.resolve();
  }
  if(stage==='late-geometry'){
    await until(()=>waiting&&d.counts.submits>prior);
    await turn();
    assert.strictEqual(wl.world,world,'geometry error scope must finish before publication');
    assert.strictEqual(nodes.gpu,screen);
    late.resolve(Error('bad geometry allocation'));
  }
  await wl.scenes.settled();
  const report=wl.scenes.report();
  assert.equal(report.current,0,stage);assert.equal(report.rejected,1,stage);
  assert.strictEqual(wl.world,world);assert.strictEqual(wl.renderer,renderer);
  assert.strictEqual(wl.io,io);assert.strictEqual(nodes.gpu,screen);
  assert.equal(report.device.refs,old.refs);assert.equal(report.device.bytes,old.bytes);
  assert.equal(report.device.scenes,1);assert.equal(report.device.retiring,0);
  assert.equal(nodes.hud.children[1].textContent,'温度变化');
  assert.ok(screen.mounted&&renderer.alive);
  screen.replaceWith=replace;d.dev.createBuffer=create;
  tap(page,'Space');wl.frame(0);assert.equal(wl.io.read().localKeys,1);
  tap(page,'KeyR');tap(page,'Digit1');await wl.scenes.settled();
  assert.equal(wl.scenes.report().current,1);
  results.push({retained:stage,reason:report.lastError.message});
}
{
  const pointer=webPage(compile(root,{portable:true,readFile(p){
    const s=readFileSync(p,'utf8');
    return p!==root&&p!==guest?s:s+`
output touches:i32=0
on pointer down(_p,_b){touches+=1}
on pointer up(_p,_b){touches+=10}
on pointer move(_p,_d){touches+=100}
on pointer wheel(_d){touches+=1000}
`;
  }}));
  const page=await player(pointer),{wl,nodes,opened,dispatch}=page,screen=nodes.gpu,first=wl.io;
  const event={clientX:9,clientY:14,pointerId:6,buttons:1,button:0,preventDefault(){},deltaY:100};
  const gate=Promise.withResolvers();
  opened[0].dev.pipelineGate=gate.promise;
  tap(page,'Digit1');await until(()=>wl.scenes.report().device.scenes===2);
  screen.send('pointerdown',event);dispatch('pointermove',event);
  gate.resolve();await turn();
  assert.equal(wl.scenes.report().current,0);
  wl.step(1);await wl.scenes.settled();
  assert.equal(first.read().touches,101);
  assert.ok(!screen.hasPointerCapture(event.pointerId));
  assert.equal(wl.scenes.report().current,1);
  dispatch('pointermove',event);dispatch('pointerup',event);
  screen.send('wheel',event);screen.send('pointerdown',event);
  wl.step(1);assert.equal(wl.io.read().touches,0);
  nodes.gpu.send('pointerdown',event);dispatch('pointermove',event);dispatch('pointerup',event);
  nodes.gpu.send('wheel',event);wl.step(1);assert.equal(wl.io.read().touches,1111);
  results.push({pointer:[first.read().touches,wl.io.read().touches]});
  for(const mode of ['suspend','loss','withdraw','drag']){
    const p=await player(pointer,{manual:false});
    const {wl,nodes,dispatch,opened,document,scheduled}=p;
    const screen=nodes.gpu,first=wl.io,owner=opened[0],delay=Promise.withResolvers();
    const count=owner.counts.submits;
    owner.dev.pipelineGate=delay.promise;
    if(mode==='drag')screen.send('pointerdown',event);
    tap(p,'Digit1');await until(()=>wl.scenes.report().device.scenes===2);
    const state=wl.hash();
    document.hidden=true;dispatch('visibilitychange');dispatch('pagehide',{persisted:true});
    dispatch('freeze');dispatch('blur');
    assert.ok(!scheduled()&&!screen.hasPointerCapture(event.pointerId));
    delay.resolve();await until(()=>owner.counts.submits>count);
    await turn();
    if(mode==='loss'){
      owner.dev.destroy();await until(()=>wl.recovered===1);
    }
    dispatch('resume');dispatch('pageshow',{persisted:true});await turn();
    assert.equal(wl.scenes.report().current,0);assert.ok(!scheduled());
    assert.strictEqual(nodes.gpu,screen);assert.equal(wl.hash(),state);
    if(mode==='withdraw')p.key('KeyR');
    document.hidden=false;dispatch('visibilitychange');await turn();assert.ok(scheduled());
    if(mode==='drag'||mode==='withdraw'){
      assert.equal(wl.scenes.report().current,0);
      await p.step();
    }
    await wl.scenes.settled();
    const id=+(mode==='suspend'||mode==='drag');
    assert.equal(wl.scenes.report().current,id);
    assert.equal(wl.scenes.report().device.scenes,1);
    assert.equal(wl.scenes.report().rejected,0);
    assert.equal(wl.lost,+(mode==='loss'));
    if(mode==='drag'){
      assert.equal(first.read().touches,11);assert.equal(wl.io.read().touches,0);
      dispatch('pointerup',event);wl.step(1);assert.equal(wl.io.read().touches,0);
    }
    tap(p,'Space');assert.equal(wl.io.read().localKeys,1);
    assert.equal(wl.trap,null);
    results.push({mode,id});
  }
}
for(const mode of ['hidden','frozen','cached','input','exit']){
  const p=await player(html,{manual:true,hidden:true}),{wl,opened,dispatch,scheduled}=p;
  const owner=opened[0],count=owner.counts.submits,first=wl.io;
  assert.ok(!scheduled());
  tap(p,'Digit1');
  if(mode!=='hidden'){
    dispatch('freeze');dispatch('pagehide',{persisted:true});
  }
  await until(()=>owner.counts.submits>count);await turn();
  if(mode==='hidden'){
    assert.equal(wl.scenes.report().current,1,'hidden-only manual request must commit');
  }else{
    assert.equal(wl.scenes.report().current,0);
    assert.equal(wl.scenes.report().waitingFor,'pagehide');
    if(mode==='exit'){
      dispatch('pagehide',{persisted:false});await until(()=>owner.counts.destroy===1);
      assert.equal(wl.scenes.report().current,0);assert.ok(!scheduled());
      results.push({manual:mode,closed:true});continue;
    }
    if(mode==='cached'){
      dispatch('resume');await turn();assert.equal(wl.scenes.report().waitingFor,'pagehide');
      dispatch('pageshow',{persisted:true});
    }else{
      dispatch('pageshow',{persisted:true});await turn();assert.equal(wl.scenes.report().waitingFor,'frozen');
      if(mode==='input')p.key('Space');
      dispatch('resume');
    }
    await turn();
    if(mode==='input'){
      assert.equal(wl.scenes.report().waitingFor,'input');
      wl.step(1);
      assert.equal(first.read().localKeys,1);
    }
    await until(()=>wl.scenes.report().current===1);
  }
  await wl.scenes.settled();assert.ok(!scheduled());
  assert.equal(wl.scenes.report().waitingFor,null);assert.equal(wl.io.read().localKeys,0);
  tap(p,'Digit0');await wl.scenes.settled();
  assert.equal(wl.scenes.report().current,0);assert.equal(wl.trap,null);
  results.push({manual:mode,roundTrip:true});
}
console.log(JSON.stringify(results));
