import assert from 'node:assert/strict';
import {scenePool} from '../../runtime/scene-pool.js';
import {device} from './mock.mjs';
import {fixture,pack} from './maps.mjs';
import {player} from './player.mjs';
globalThis.GPUTextureUsage={TEXTURE_BINDING:4,COPY_DST:2};
const shape=[4,4,1],grid=i=>new Uint8Array(64).fill(i);
function recording(n){
  const {dev,uploaded}=device();
  dev.queue.onSubmittedWorkDone=()=>Promise.resolve();
  return {dev,uploaded,pool:scenePool(dev,n)};
}
{
  // An impossible request must not evict the live owner's idle cache.
  const {pool,uploaded}=recording(64);
  const a=pool.scene();
  await a.volume(shape,grid(1));a.commit();a.close();await pool.settled();
  const b=pool.scene(63);
  await assert.rejects(b.volume(shape,grid(2)),e=>e.code==='WORLD_BUDGET'&&e.details.shortfall===1);
  await pool.settled();b.close();
  assert.equal(uploaded.length,1);
  assert.equal(pool.report().evicted,0);
  assert.equal(pool.report().idle,64);
  const c=pool.scene(64);
  await c.volume(shape,grid(1));
  assert.equal(uploaded.length,1);assert.equal(pool.report().hits,1);
  c.close();await pool.settled();pool.trim();
  assert.equal(pool.report().bytes,0);
}
for(const mode of ['accept','failure','closed']){
  const {dev,pool,uploaded}=recording(256);
  const a=pool.scene(64),gate=Promise.withResolvers();
  dev.gate=gate.promise;
  const first=a.volume(shape,grid(0)),same=a.volume(shape,grid(0));
  assert.equal(a.capacity().worldCharged,64);
  await assert.rejects(a.volume(shape,grid(1)),e=>e.code==='WORLD_BUDGET'&&e.details.worldCharged===64);
  assert.equal(uploaded.length,1);
  if(mode==='closed')a.close();
  gate.resolve(mode==='failure'?Error('validation refused'):null);
  if(mode==='accept'){
    const [h,i]=await Promise.all([first,same]);
    h.release();assert.equal(a.capacity().worldCharged,64);
    i.release();
  }else for(const job of [first,same])await assert.rejects(job,mode==='closed'?/closed scene/:/validation refused/);
  await pool.settled();
  assert.equal(pool.report().bytes,0);
  if(mode!=='closed'){
    assert.equal(a.capacity().worldCharged,0);
    const replacement=await a.volume(shape,grid(2));
    assert.equal(uploaded.length,2);
    replacement.release();a.close();await pool.settled();
    assert.equal(pool.report().bytes,0);
  }
}
// The raw .wl uses two distinct immutable 66x66x66 maps. Neither can
// fit the declared 1 MiB child budget even if the device has ample space.
const patch=(s,child)=>!child?s:s.replace('adaptive:false','adaptive:false,budgetMB:1')
  .replace(',0.5)',',0.09375)');
const {html}=pack(fixture({rootMap:false,childMap:false,patch}));
const {wl,key,opened:[d]}=await player(html);
const before=wl.scenes.report().device,n=d.uploaded.length;
key('Digit1');wl.step(1);await wl.scenes.settled();
const r=wl.scenes.report();
assert.equal(r.current,0);
assert.equal(r.lastError.code,'WORLD_BUDGET');
assert.equal(r.lastError.details.worldCharged,2048);
assert.equal(r.lastError.details.shortfall,2048+66**3*4-1048576);
assert.equal(d.uploaded.length,n);
for(const k of ['bytes','host','refs','peak','peakHost'])assert.equal(r.device[k],before[k],k);
assert.ok(wl.renderer.alive);
