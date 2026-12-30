// Interleave a new foreground input with an unpublished successor. Only
// hold an existing notification. Do not create a submit, a fence or a tick.
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {fixture,pack} from './maps.mjs';
import {player} from './player.mjs';

async function until(f){
  for(let i=0;i<2000&&!f();i++)await turn();
  assert.ok(f(),'ownership transition did not settle');
}
const images=d=>d.uploaded.filter(x=>x.texture.width===128&&x.texture.height===128);
const planes=d=>d.allocations.filter(x=>x.sampleCount===4&&x.alive);
const mipBytes=4*(128**2+64**2+32**2+16**2+8**2+4**2+2**2+1);
async function run(kind,limit=null,lose=false){
  const mesh=kind==='mesh'||kind==='pipe',alias=kind==='alias',same=kind==='same',cap=kind==='cap';
  const patch=(s,child)=>{
    if(child)return s;
    if(limit!==null)s=s.replace('scenes:{','scenes:{budgetMB:'+limit/1048576+',');
    if(cap)s=s.replace('adaptive:false','adaptive:false,budgetMB:49.47');
    if(alias){
      // The visible surface already holds these pixels with another sampler.
      s=s.replace('material Finish','texture Copy from "other.png" srgb mipmap repeat\n'+
        'material Hidden {surface(f){return Surface{normal:f.normal,albedo:sample2d(Copy,f.uv).xyz}}}\nmaterial Finish')
        .replace('draw asset.Block with Finish','draw asset.Block with Hidden');
    }else s=s.replace('place asset.Block with Finish','place asset.Block with asset.Brushed');
    if(mesh)s=s.replace('draw asset.Block','draw asset.Pipe');
    return s.replace('for k in 0..5 {','if localKeys==1 { for k in 0..5 {').trimEnd()+'\n}';
  };
  const {html}=pack(fixture({patch,w:128,h:128,rootMap:kind!=='mesh',childMap:same}));
  const page=await player(html,{packed:true}),{wl,opened:[d]}=page;
  const report=()=>wl.scenes.report(),visible=wl.renderer,initial=planes(d);
  const label=kind+' limit='+limit+' loss='+lose;
  assert.equal(initial.length,3,label);
  assert.equal(images(d).length,Number(alias),label);
  const gate=Promise.withResolvers(),done=d.dev.queue.onSubmittedWorkDone;
  let held=false;
  d.dev.queue.onSubmittedWorkDone=()=>{
    held=true;d.dev.queue.onSubmittedWorkDone=done;return gate.promise;
  };
  page.key('Digit1');wl.step(1);await until(()=>held);
  const start=report(),staged=start.device.bytes;
  assert.equal(start.current,0);assert.equal(start.staging,1);assert.equal(start.device.scenes,2);
  assert.equal(images(d).length,Number(alias||same),'foreground uploaded too soon');
  const shared=planes(d).length===initial.length;
  assert.equal(planes(d).length,shared?3:6);
  if(limit===null||alias)assert.ok(!shared,'unneeded sharing '+label);

  // Revealing the dynamic mesh may replace the whole vertex/index arena.
  // Its old buffer remains charged until the queue notification.
  page.key('Space');wl.step(1);
  const submitted=wl.frame(0),after=report();
  assert.equal(wl.io.read().localKeys,1);
  assert.equal(submitted,!cap,label+' '+after.lastError?.message);
  assert.equal(after.current,0);assert.equal(wl.renderer,visible);
  assert.ok(visible.alive&&initial.every(t=>t.alive));
  if(cap){
    assert.equal(after.lastError.code,'WORLD_BUDGET');
    assert.ok(after.lastError.details.shortfall>0);
    assert.equal(images(d).length,0);
  }else{
    assert.equal(after.rejected,0,label);
    const imageCost=alias||kind==='mesh'?0:mipBytes;
    const geometryCost=mesh?visible.geometry.capacity:0;
    assert.equal(after.device.bytes-staged,imageCost+geometryCost,label);
    if(mesh)assert.ok(geometryCost>0);
    if(alias)assert.ok(wl.textures.stats.Copy.reused);
    // Unpublished B cannot lend its image to the still-visible A.
    const uploads=images(d);
    assert.equal(uploads.length,same?2:kind==='mesh'?0:1,label);
    if(same)assert.notEqual(uploads[0].texture,uploads[1].texture);
  }
  if(lose){
    d.dev.destroy();await until(()=>wl.recovered===1);
    assert.equal(page.opened.length,2);
    wl.frame(0);
    assert.equal(images(page.opened[1]).length,1);
    assert.ok(!images(d).some(x=>x.texture===images(page.opened[1])[0].texture));
  }
  gate.resolve();await wl.scenes.settled();
  const end=report();
  assert.equal(end.current,cap||lose?0:1,label);
  assert.equal(end.device.scenes,1);assert.equal(end.device.retiring,0);
  assert.ok(end.device.peak<=end.device.limit);
  assert.equal(planes(page.opened.at(-1)).length,3);
  if(!cap&&!lose){
    assert.equal(end.rejected,0,label);
    assert.ok(initial.every(t=>t.alive===shared),label);
    if(same)assert.ok(images(d)[0].texture.alive&&!images(d)[1].texture.alive);
    else assert.ok(images(d).every(x=>!x.texture.alive));
  }
  page.dispatch('pagehide',{persisted:false});await wl.scenes.settled();
  assert.equal(report().device.bytes,0);
  return {staged,shared};
}

// Measure the independent staged footprint for each program, then vary only
// its declared device budget. Exercise both sides of the old refusal windows.
for(const [kind,deltas] of [
  ['image',[-8192,8192,131072]],['mesh',[-1024,1024,8192]],
  ['pipe',[85000,88000,98000]],['alias',[8192]],['same',[8192]],['cap',[8192]]
]){
  const {staged}=await run(kind);
  for(const delta of deltas){
    const r=await run(kind,staged+delta);
    if(kind==='alias')assert.equal(r.staged,staged);
    if(kind==='same'||kind==='image'&&delta<131072||kind==='mesh'&&delta<8192||kind==='pipe'&&delta<98000){
      assert.ok(r.shared&&r.staged<staged,kind+' delta='+delta);
    }
  }
  if(kind==='same')await run(kind,staged+8192,true);
}
console.log('scene admission: late map, arena growth, combined demand, aliases, world cap and loss passed');
