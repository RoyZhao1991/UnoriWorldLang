// Two virtual files with the same basename deliberately compile to identical
// Wasm and private state layouts. The original leaf is also a standalone page.
import {page,press,start}from'./link.mjs';
import assert from 'node:assert/strict';
import {setImmediate as turn}from'node:timers/promises';
async function until(ok){
 for(let i=0;i<3000;i++){if(ok())return;await turn();}
 assert.fail('unresolved transition');
}
async function select(app,id){
 await press(app,'Digit'+id);await app.wl.scenes.settled();
 const {current,device,lastError}=app.wl.scenes.report();
 assert.equal(current,id,JSON.stringify(lastError));
 assert.equal(device.scenes,1);
 assert.equal(device.retiring,0);
}
async function close(app){
 app.dispatch('pagehide',{persisted:false});
 await until(()=>app.opened.at(-1).counts.destroy===1);
 const r=app.wl.scenes?.report().device;
 if(r){assert.equal(r.scenes,0);assert.equal(r.bytes,0);assert.equal(r.refs,0);}
}
async function refuse(wl,state){
 const before=await wl.world.snapshot();
 assert.throws(()=>wl.world.restore(state),/another world|Invalid saved checkpoint/);
 assert.deepEqual(await wl.world.snapshot(),before);
}
function envelope(s){
 return [s,s.clock,s.checkpoint,s.checkpoint?.clock].filter(Boolean);
}
for(const release of [false,true]){
 const {html,stream,chunks,standalone,root,child}=page(release);
 assert.notEqual(html,stream);
 assert.equal(chunks.size,1);
 const app=await start(html,release),{wl}=app;
 const rootWorld=wl.world;
 await press(app,'Space');await press(app,'KeyS');
 const first=await rootWorld.snapshot();assert(first.checkpoint);
 for(const s of envelope(first))assert.equal(s.buildIdentity,root);
 await select(app,1);
 const original=wl.world;
 await assert.rejects(()=>rootWorld.snapshot(),{code:'E_GPU_NOT_READY'});
 assert.throws(()=>rootWorld.restore(first),{code:'E_GPU_NOT_READY'});
 await refuse(wl,first);
 assert.equal((await original.snapshot()).checkpoint,undefined);
 assert.equal(original.recovery,null);
 await press(app,'Space');await press(app,'KeyS');
 const one=await original.snapshot();
 assert(one.checkpoint);assert.equal(wl.io.read().count,7);
 for(const s of envelope(one))assert.equal(s.buildIdentity,one.buildIdentity);
 await select(app,2);
 const two=await wl.world.snapshot();
 assert.equal(two.checkpoint,undefined);
 assert.equal(wl.io.read().count,0);
 assert.notEqual(two.buildIdentity,one.buildIdentity);
 await refuse(wl,one);
 await refuse(wl,{...two,checkpoint:one.checkpoint});
 await refuse(wl,{...two,clock:one.clock});
 await refuse(wl,{...two,checkpoint:{...one.checkpoint,buildIdentity:two.buildIdentity}});
 await select(app,1);assert.equal(wl.io.read().count,0);
 assert.equal((await wl.world.snapshot()).checkpoint,undefined);
 wl.world.restore(structuredClone(one));assert.equal(wl.io.read().count,7);
 await select(app,0);
 assert.equal((await wl.world.snapshot()).checkpoint,undefined);
 wl.world.restore(first);assert.equal(wl.io.read().count,1);
 await close(app);
 const peer=await start(stream,release,{chunks});
 await select(peer,1);
 assert.equal(peer.wl.scenes.report().pages.ready,1);
 peer.wl.world.restore(structuredClone(one));
 assert.equal(peer.wl.io.read().count,7);
 await press(peer,'Space');assert.equal(peer.wl.io.read().count,14);
 await press(peer,'KeyL');assert.equal(peer.wl.io.read().count,7);
 await select(peer,2);
 assert.equal(peer.wl.scenes.report().pages.ready,2);
 await refuse(peer.wl,one);
 await close(peer);
 const other=await start(page(release,true).html,release);await select(other,1);
 await refuse(other.wl,one);await close(other);
 const unit=await start(standalone,release);
 const single=await unit.wl.world.snapshot();
 assert.equal(single.buildIdentity,child);
 await refuse(unit.wl,one);
 console.log(JSON.stringify({mode:'entry',release,sameChildBytes:true,uniqueEntries:true,transport:true,explicitRestore:7}));
}
for(const release of [false,true])for(const interrupt of [false,true]){
 const {html}=page(release);
 const gate=Promise.withResolvers(),later=Promise.withResolvers();
 const app=await start(html,release,{onDevice:({dev},i)=>{if(i===1)dev.pipelineGate=gate.promise;}});
 const {wl,opened,nodes}=app;
 await select(app,1);const old=wl.world,io=wl.io,screen=nodes.gpu;
 wl.io.write({gain:11});await press(app,'Space');await press(app,'KeyS');
 const stable=await old.snapshot();assert(stable.checkpoint);
 await press(app,'Space');assert.equal(wl.io.read().count,22);
 old.lineage.add({id:'leaf',source:'linked',views:[{kind:'text',key:'leaf'}]});old.lineage.focus('leaf');
 old.pause();
 opened[0].dev.pipelineGate=later.promise;
 await press(app,'Digit2');
 await until(()=>wl.scenes.report().device?.scenes===2);
 const before=await old.snapshot(),read=wl.io.read();
 const pending=interrupt?old.snapshot():null;
 opened[0].dev.destroy();
 await until(()=>opened.length===2);
 assert.equal(wl.world,null);
 if(pending)assert.equal((await pending).code,'E_GPU_NOT_READY');
 await assert.rejects(()=>old.snapshot(),{code:'E_GPU_NOT_READY'});
 assert.throws(()=>old.restore(before),{code:'E_GPU_NOT_READY'});
 gate.resolve();
 await until(()=>wl.world&&wl.world!==old);
 later.resolve();await wl.scenes.settled();
 const report=wl.scenes.report(),current=await wl.world.snapshot(),status=wl.world.recovery;
 assert.equal(report.current,1);
 assert.equal(report.device.scenes,1);assert.equal(report.device.retiring,0);
 assert.equal(nodes.gpu,screen);assert.equal(wl.io,io);
 assert.equal(wl.world.paused,true);assert.deepEqual(wl.io.read(),read);
 assert.equal(wl.world.lineage.focused,'leaf');
 assert.equal(current.buildIdentity,before.buildIdentity);
 assert.deepEqual(current.clock,before.clock);assert.deepEqual(current.checkpoint,stable.checkpoint);
 assert.equal(status.checkpoint,'available');
 assert.equal(status.snapshotsInterrupted,Number(interrupt));
 assert.equal(status.partial,interrupt);
 wl.world.resume();
 await press(app,'Space');assert.equal(wl.io.read().count,33);
 await press(app,'KeyL');assert.equal(wl.io.read().count,11);
 await select(app,2);
 const fresh=await wl.world.snapshot();
 assert.equal(wl.io.read().count,0);assert.equal(wl.world.recovery,null);
 assert.equal(fresh.checkpoint,undefined);assert.equal(wl.world.lineage.focused,null);
 assert.equal(wl.world.paused,false);
 await refuse(wl,current);
 await close(app);
 console.log(JSON.stringify({mode:'loss',release,interrupt,retained:22,checkpoint:11,newEntry:0,leases:report.device.scenes,closed:0}));
}
