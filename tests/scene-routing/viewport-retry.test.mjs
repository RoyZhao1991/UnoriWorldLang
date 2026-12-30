// Public resize events during a real linked-program swap, using the CPU
// recording device. The only injected delays are existing queue callbacks.
// --legacy documents the failure on 0322e9b. Default mode requires recovery.
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {fixture,pack} from './maps.mjs';
import {player} from './player.mjs';

const legacy=process.argv.includes('--legacy');
const sizes=page=>[page.nodes.gpu.width,page.nodes.gpu.height];
async function until(check){
  for(let i=0;i<2000&&!check();i++)await turn();
  assert.ok(check(),'ownership transition did not settle');
}
function build(release,capped=false){
  const patch=(s,child)=>child?s:s.replace('scenes:{',capped?'budgetMB:54,scenes:{':'scenes:{budgetMB:104,');
  return pack(fixture({rootMap:false,childMap:false,release,patch})).html;
}
async function frames(page,n){
  for(let i=0;i<n;i++){assert.ok(page.scheduled());await page.step();}
}
async function resize(page,w,h){
  page.context.innerWidth=w;page.context.innerHeight=h;
  page.dispatch('resize');await frames(page,1);
}
async function close(page){
  page.dispatch('pagehide',{persisted:false});await page.wl.scenes.settled();await turn();
  assert.equal(page.wl.scenes.report().device.bytes,0);
}

const rows=[];
for(const release of [false,true]){
  const html=build(release);
  for(const mode of ['publish','cancel','latest','permanent']){
    const page=await player(html,{manual:false,packed:mode!=='latest',diagnostics:!release});
    const {opened:[d],wl}=page,report=()=>wl.scenes.report();
    const stage=Promise.withResolvers(),retire=Promise.withResolvers();
    let first=true;
    const done=d.dev.queue.onSubmittedWorkDone;
    d.dev.queue.onSubmittedWorkDone=()=>{
      if(!first)return retire.promise;
      first=false;return stage.promise;
    };
    page.key('Digit1');await frames(page,1);await until(()=>!first);
    assert.equal(report().device.scenes,2);assert.equal(report().current,0);
    const permanent=mode==='permanent',cancel=mode==='cancel';
    const request=permanent?[1920,1080]:mode==='latest'?[512,288]:[640,360];
    await resize(page,...request);
    assert.equal(report().lastError.code,'BUDGET');
    if(mode==='latest'){
      // No second window resize. The newest DPR supersedes the pending size.
      page.context.devicePixelRatio=1.25;await frames(page,1);
    }
    const {lastError:{details:q},rejected}=report();
    const target=permanent?request:[640,360];
    assert.deepEqual([q.w,q.h],target);assert.ok(q.shortfall>0);
    assert.deepEqual(sizes(page),[128,72]);
    if(!legacy&&!release){
      const {request,canvas}=wl.diagnostics().viewport;
      assert.deepEqual([request.width,request.height],target);
      assert.deepEqual([canvas.width,canvas.height],[128,72]);
      assert.equal(request.density,mode==='latest'?1.25:1);
      request.width=1;assert.equal(wl.diagnostics().viewport.request.width,target[0]);
    }
    await frames(page,3);assert.equal(report().rejected,rejected,'polled while still staged');
    if(cancel){page.key('KeyR');await frames(page,1);}
    stage.resolve();
    await until(()=>report().device.scenes===1&&report().device.retiring>0);
    assert.equal(report().current,cancel?0:1);
    // A lease is gone, but the physical bytes have not been reclaimed.
    await frames(page,3);
    assert.deepEqual(sizes(page),[128,72]);
    assert.equal(report().rejected,rejected,'polled before the retirement fence');
    d.dev.queue.onSubmittedWorkDone=done;retire.resolve();
    await wl.scenes.settled();await turn();
    const freed=report().device;
    assert.equal(freed.retiring,0);
    assert.ok(permanent?freed.bytes+q.required>freed.limit:freed.bytes+q.required<=freed.limit);
    const offset=d.trace.length;
    await frames(page,5);await wl.scenes.settled();
    const observed=sizes(page);
    if(!legacy&&!release){
      const {canvas}=wl.diagnostics().viewport;
      assert.deepEqual([canvas.width,canvas.height],observed);
    }
    const drew=d.trace.slice(offset).some(([op,colors])=>op==='begin'&&colors.some(([view])=>
      view?.[3]===4&&view[1]===target[0]&&view[2]===target[1]));
    // Reissuing the same dimensions is an independent positive control.
    // For an impossible target a smaller explicit request must still work.
    await resize(page,...(permanent?[640,360]:request));await wl.scenes.settled();
    assert.deepEqual(sizes(page),[640,360]);
    assert.ok(report().rejected<=rejected+Number(permanent),'retry storm');
    rows.push({release,mode,shortfall:q.shortfall,charged:q.charged,freedTo:freed.bytes,observed,drew});
    await close(page);
  }
}

// Distinguish the explicit per-world ceiling from a shortage in the pool.
const page=await player(build(false,true),{manual:false,packed:true});
await resize(page,640,360);
const {code,details}=page.wl.scenes.report().lastError;
assert.ok(details.required>details.worldAvailable&&details.required<=details.deviceAvailable);
await frames(page,5);
assert.equal(page.wl.scenes.report().rejected,1);assert.deepEqual(sizes(page),[128,72]);
await close(page);
console.log(JSON.stringify({legacy,rows,worldRefusal:code}));
for(const {mode,release,observed,drew} of rows){
  const retry=!legacy&&mode!=='permanent';
  assert.deepEqual(observed,retry?[640,360]:[128,72],mode+' release='+release);
  assert.equal(drew,retry,'submitted MSAA extent does not match the requested viewport');
}
assert.equal(code,legacy?'BUDGET':'WORLD_BUDGET');

// Manual playback has no automatic frame to repair a rejected extent.
// A late completion from a lost device must not size its replacement.
if(!legacy){
  const html=build(false);
  for(const mode of ['manual','loss','loss-latest','loss-refused','close','supersede']){
    const replacement=Promise.withResolvers();
    const page=await player(html,{packed:true,diagnostics:true,
      onDevice:(_,i)=>i===1?replacement.promise:undefined});
    const {wl,opened:[d],context,dispatch}=page;
    let first=true;
    const pending=Promise.withResolvers(),drain=d.dev.queue.onSubmittedWorkDone;
    d.dev.queue.onSubmittedWorkDone=()=>{first=false;return pending.promise;};
    page.key('Digit1');wl.step(1);await until(()=>!first);
    context.innerWidth=640;context.innerHeight=360;
    dispatch('resize');
    assert.equal(wl.scenes.report().lastError.code,'BUDGET');
    assert.deepEqual(sizes(page),[128,72]);
    if(mode==='close')dispatch('pagehide',{persisted:false});
    if(mode==='supersede'){
      context.innerWidth=192;context.innerHeight=108;dispatch('resize');
      assert.deepEqual(sizes(page),[192,108]);
    }
    if(mode.startsWith('loss')){
      d.dev.destroy();await until(()=>page.opened.length===2);
      if(mode!=='loss'){
        // The old renderer is dead. A resize must not bypass the next
        // device's viewport check or poison its initial allocation.
        const [w,h]=mode==='loss-refused'?[1920,1080]:[400,224];
        context.innerWidth=w;context.innerHeight=h;dispatch('resize');
        assert.deepEqual(sizes(page),[128,72]);
        if(mode==='loss-latest')context.devicePixelRatio=1.25;
      }
      replacement.resolve();await until(()=>wl.recovered===1);
      const target=mode==='loss'?[640,360]:mode==='loss-latest'?[500,280]:[128,72];
      assert.deepEqual(sizes(page),target,mode+' before old queue settles');
      const {request}=wl.diagnostics().viewport;
      assert.deepEqual([request.width,request.height],mode==='loss-refused'?[1920,1080]:target);
      assert.equal(wl.scenes.report().rejected,mode==='loss-refused'?2:1);
      assert.ok(wl.frame(0));
      assert.ok(page.opened[1].trace.some(([op,colors])=>op==='begin'&&colors.some(([view])=>
        view?.[3]===4&&view[1]===target[0]&&view[2]===target[1])),mode+' on new device');
    }
    const before=sizes(page);
    context.innerWidth=512;context.innerHeight=288;
    d.dev.queue.onSubmittedWorkDone=drain;pending.resolve();
    await wl.scenes.settled();await turn();
    assert.deepEqual(sizes(page),mode==='manual'?[512,288]:before,mode);
    if(mode==='manual'){
      assert.equal(wl.scenes.report().current,1);
      assert.ok(wl.frame(0));await wl.scenes.settled();
    }
    if(mode!=='close')await close(page);
    else assert.equal(wl.scenes.report().device.bytes,0);
  }
}

// The swap may already have finished when the resize arrives. The queue
// fence alone can make a request affordable, without a new selection.
if(!legacy)for(const possible of [true,false]){
  const p=await player(build(false),{packed:true});
  const {wl,opened:[d],context}=p,report=()=>wl.scenes.report();
  const fence=Promise.withResolvers(),drain=d.dev.queue.onSubmittedWorkDone;
  let submitted=false;
  d.dev.queue.onSubmittedWorkDone=()=>{
    if(submitted)return fence.promise;
    submitted=true;return drain();
  };
  p.key('Digit1');wl.step(1);
  await until(()=>report().current===1&&report().device.retiring>0);
  await turn();
  context.innerWidth=possible?640:1920;context.innerHeight=possible?360:1080;
  p.dispatch('resize');
  const {details}=report().lastError;
  assert.equal(details.shortfall<=details.retiring,possible);
  assert.equal(report().staging,null);
  d.dev.queue.onSubmittedWorkDone=drain;fence.resolve();
  await wl.scenes.settled();await turn();
  assert.deepEqual(sizes(p),possible?[640,360]:[128,72]);
  assert.equal(report().rejected,1);
  await close(p);
}
