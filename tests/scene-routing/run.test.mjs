import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {setImmediate as yieldTurn} from 'node:timers/promises';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {player} from './player.mjs';
const root=fileURLToPath(new URL('root.wl',import.meta.url)),child=fileURLToPath(new URL('entries/capacity.wl',import.meta.url));
const read=p=>readFileSync(p,'utf8');
const page=(edit=(p,s)=>s,release=false)=>webPage(compile(root,{release,portable:true,readFile:p=>edit(p,read(p))}));
async function until(f){
  for(let i=0;i<2000;i++){if(f())return;await yieldTurn();}
  assert.fail('expected transition did not occur');
}
const html=page();
const {wl,key,dispatch,nodes,opened,messages,context}=await player(html);
const report=()=>wl.scenes.report(),idle=()=>wl.scenes.settled();
const step=code=>{dispatch('keyup',{code,preventDefault(){}});key(code);wl.step(1);};
const original=nodes.gpu;
const world=wl.world,old=wl.io,renderer=wl.renderer;
const saved=await wl.world.snapshot();
const [d]=opened;
assert.ok(renderer.alive);
assert.equal(report().device.availableVRAM,null);
assert.equal(report().device.scenes,1);
assert.equal(report().current,0);
assert.equal(nodes.hud.children[1].textContent,'温度变化');
assert.equal(report().device.created,3);
assert.equal(report().device.hits,0);
step('Digit0');await idle();
assert.equal(wl.world,world);
step('KeyX');await idle();
wl.step(6);await idle();
assert.equal(report().rejected,1);
assert.equal(report().lastError.code,'SCENE_INDEX');
assert.equal(report().current,0);
assert.equal(nodes.gpu,original);
assert.ok(original.mounted);
assert.ok(wl.io.read().phase>0);
assert.equal(wl.trap,null);
// Latest request supersedes an in-flight pipeline. The hidden renderer
// releases its lease without waiting for the driver's promise.
const wait=Promise.withResolvers();
d.dev.pipelineGate=wait.promise;
step('Digit1');
await until(()=>report().device.scenes===2);
step('Digit0');await idle();
assert.equal(report().current,0);
assert.equal(report().device.scenes,1);
assert.equal(report().superseded,1);
wait.resolve();delete d.dev.pipelineGate;
for(const reset of ['KeyR','KeyC']){
  const hold=Promise.withResolvers();d.dev.pipelineGate=hold.promise;
  step('Digit1');await until(()=>report().device.scenes===2);
  step(reset);await idle();
  assert.equal(wl.io.read().route,-1);
  assert.equal(report().current,0);assert.equal(report().device.scenes,1);
  hold.resolve();delete d.dev.pipelineGate;
}
assert.equal(report().superseded,3);
assert.equal(wl.io.read().phase,0);
// Simulate actual allocation refusal; a later retry is explicit.
d.dev.gate=Promise.resolve(Error('simulated allocation rejection'));
step('Digit1');await idle();
const failure=report();
assert.equal(failure.current,0);
assert.equal(failure.rejected,2,JSON.stringify(failure.lastError));
assert.match(failure.lastError.message,/allocation rejection/);
assert.strictEqual(nodes.gpu,original);assert.strictEqual(wl.io,old);
assert.equal(report().device.scenes,1);
assert.equal(d.counts.destroy,0);
const p=wl.io.read().phase;
step('Space');wl.step(4);wl.frame(0);await idle();
assert.equal(wl.io.read().localKeys,1);
assert.ok(wl.io.read().phase>p);
assert.equal(report().rejected,2);
assert.ok(wl.renderer.alive);
step('KeyR');
// Events posted while the renderer is queued belong to the old world.
// An ordinary tick delivers them before publication.
const delay=Promise.withResolvers();
d.dev.pipelineGate=delay.promise;
step('Digit1');
await until(()=>report().device.scenes===2);
dispatch('keyup',{code:'Space',preventDefault(){}});key('Space');delay.resolve();delete d.dev.pipelineGate;
const submits=d.counts.submits;
await until(()=>d.counts.submits>submits);
await yieldTurn();
assert.strictEqual(nodes.gpu,original);
wl.step(1);await idle();
assert.equal(old.read().localKeys,2);
assert.equal(report().current,1,JSON.stringify(messages));
assert.equal(report().changes,1);
assert.equal(nodes.hud.children[1].textContent,'容量增长');
assert.notEqual(nodes.gpu,original);
assert.ok(nodes.gpu.mounted);
assert.equal(original.mounted,false);
assert.equal(renderer.alive,false);
assert.equal(wl.io.read().route,-1);
assert.equal(wl.io.read().phase,0);
assert.equal(wl.io.read().localKeys,0);
assert.equal(report().device.scenes,1);
assert.equal(report().device.created,3);
assert.ok(report().device.hits>=2);
assert.equal(opened.length,1);
assert.equal(d.counts.destroy,0);
assert.throws(()=>wl.world.restore(saved),/another world/);
assert.throws(()=>world.restore(saved),/Inactive/);
await assert.rejects(()=>world.snapshot(),/Inactive/);
dispatch('keyup',{code:'Digit1',preventDefault(){}});
dispatch('keydown',{code:'Space',repeat:true,preventDefault(){}});
wl.step(1);assert.equal(wl.io.read().localKeys,0);
step('Space');assert.equal(wl.io.read().localKeys,1);
const second=await wl.world.snapshot();
const firstGuest=wl.world;
step('Digit0');await idle();
assert.equal(report().current,0);assert.equal(wl.io.read().route,-1);
assert.notStrictEqual(wl.world,world);
assert.equal(nodes.hud.children[1].textContent,'温度变化');
wl.world.restore(saved);
step('Digit1');await idle();
assert.equal(report().current,1);
assert.notStrictEqual(wl.world,firstGuest);
assert.equal(wl.io.read().localKeys,0);
wl.world.restore(structuredClone(second));
assert.equal(wl.io.read().localKeys,1);
// A restore cancels an in-flight request and does not synthesize a
// request by changing the output cell.
step('Digit0');
wl.world.restore(second);
await idle();wl.step(1);await idle();
assert.equal(report().current,1);
assert.equal(wl.trap,null);
const successful=report();
assert.equal(successful.device.scenes,1);
assert.equal(successful.device.retiring,0);
assert.equal(successful.device.created,3);
assert.equal(d.counts.destroy,0);
// Loss invalidates both leases. One fresh device recovers the previously
// active world, retaining its CPU identity without publishing stale work.
const pending=Promise.withResolvers();
d.dev.pipelineGate=pending.promise;
step('Digit0');await until(()=>report().device?.scenes===2);
const cpu=wl.hash();
d.dev.destroy();
await until(()=>wl.recovered===1);
pending.resolve();await idle();
assert.equal(wl.lost,1);assert.equal(opened.length,2);
assert.equal(report().current,1);
assert.equal(report().device.scenes,1);
assert.equal(wl.hash(),cpu);
assert.ok(wl.renderer.alive);
assert.equal(wl.trap,null);
wl.frame(0);await idle();
// Device caps reject an excessive resize before the visible canvas changes.
const prior=[nodes.gpu.width,nodes.gpu.height];context.devicePixelRatio=100;
context.innerWidth=16000;context.innerHeight=12000;
opened[1].dev.limits.maxTextureDimension2D=128;
dispatch('resize');
assert.deepEqual([nodes.gpu.width,nodes.gpu.height],prior);
assert.equal(report().lastError.code,'DIMENSIONS');
assert.ok(wl.renderer.alive);
const released=await player(page(undefined,true),{manual:false});
for(const [code,n] of [['Digit1',1],['Digit0',0]]){
  released.key(code);await released.step();await released.wl.scenes.settled();
  assert.equal(released.wl.scenes.report().current,n);
  assert.equal(released.wl.io.read().route,-1);
}
assert.equal(released.opened.length,1);
assert.equal(released.messages.length,0);
released.dispatch('pagehide',{persisted:true});
assert.ok(released.nodes.gpu.mounted);
released.dispatch('pagehide',{persisted:false});
await until(()=>released.opened[0].counts.destroy===1);
const closed=released.wl.scenes.report().device;
assert.equal(closed.state,'closed');assert.equal(closed.scenes,0);assert.equal(closed.bytes,0);
console.log(JSON.stringify({changes:successful.changes,rejected:successful.rejected,superseded:successful.superseded,
 created:successful.device.created,hits:successful.device.hits,scenes:successful.device.scenes,bytes:successful.device.bytes,
 peak:successful.device.peak,recovered:wl.recovered,release:released.wl.scenes.report().changes}));
