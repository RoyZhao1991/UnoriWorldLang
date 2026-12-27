import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from '../src/chrome.mjs';
import {ROOT} from './util.mjs';

// Only the public release API and actual DOM input. No manual clock,
// inspection hooks, internal memory, development server or live network.
test('offline gearbox: depth, capture, cancellation, material, hand-off, branch, restore and one subsequent event',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'wl-gear-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const file=join(folder,'gear.html');
  writeFileSync(file,webPage(compile(join(ROOT,'examples/mechanism/main.wl'),{release:true,portable:true})));
  const browser=await launch({width:1280,height:720,developer:false});
  t.after(()=>browser.close());
  const p=await browser.page('about:blank');
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await p.cdp('Page.navigate',{url:pathToFileURL(file).href});
  await p.ready(30000);
  let serial=0;
  const state=()=>p.ev('wl.io.state()');
  const issue=(action,args={})=>p.ev(`(()=>{
    const {generation,revision,branch}=wl.io.state();
    return wl.io.command({source:'user',id:'test-${++serial}',generation,revision,branch,
      expires:Date.now()+10000,action:'${action}',...${JSON.stringify(args)}})
  })()`);
  async function ok(action,args) {
    const r=await issue(action,args);
    assert.equal(r.status,'applied',JSON.stringify(r));
    return r;
  }
  async function until(expr) {
    assert.ok(await p.until('(()=>{const s=wl.io.state(),o=s.outputs;return '+expr+'})()'),expr+' '+JSON.stringify((await state()).outputs));
  }
  const point=([x,y])=>[Math.round(640+360*x),Math.round(360-360*y)];
  const down=(xy,count=1)=>p.mouse('mousePressed',...xy,{button:'left',buttons:1,clickCount:count});
  const up=(xy,count=1)=>p.mouse('mouseReleased',...xy,{button:'left',buttons:0,clickCount:count});
  await ok('set',{changes:{rpm:0},units:{rpm:'rpm'}});
  await until('o.speeds[0]===0 && o.massKg>1.5');
  const base=await state();
  await p.ev("window.observed=[];window.stopWatch=wl.io.subscribe(['outputs.captured','values.explode'],e=>observed.push(e));true");
  const cover=point(base.outputs.coverPoint);
  const rear=point(base.outputs.followerPoint);
  await p.mouse('mouseMoved',...cover);
  await until('o.hover===1 && o.behind===2');
  await down(cover);
  await until('o.captured===1');
  assert.ok(await p.ev("observed.some(e=>e.origin==='frame'&&e.current['outputs.captured']===1)"));
  await p.mouse('mouseMoved',cover[0]-110,cover[1]+36,{buttons:1,button:'left'});
  await until('o.positions[0]>.72');
  const moved=await state();
  assert.deepEqual(moved.outputs.positions.slice(1),[0,0]);
  assert.deepEqual(moved.outputs.cameraEye,base.outputs.cameraEye);
  await p.mouse('mouseMoved',-30,300,{buttons:1,button:'left'});
  await up([-30,300]);
  await until('!o.captured && o.positions[0]<.361');
  assert.equal((await state()).outputs.actions,0);
  await down(cover);
  await until('o.captured===1');
  await p.ev("window.dispatchEvent(new Event('blur'))");
  await until('o.captured===0');
  await up(cover);
  assert.equal((await state()).outputs.actions,0);
  await p.ev("window.ownerId=null;document.querySelector('canvas').addEventListener('gotpointercapture',e=>window.ownerId=e.pointerId,{once:true});true");
  await down(cover);
  await until('o.captured===1');
  await ok('save',{key:'duringDrag'});
  // A down may only have scheduled capture. Move once to commit it.
  await p.mouse('mouseMoved',cover[0]+1,cover[1],{buttons:1,button:'left'});
  assert.ok(await p.until('ownerId!==null'));
  await p.ev("document.querySelector('canvas').releasePointerCapture(ownerId)");
  await p.mouse('mouseMoved',cover[0]+2,cover[1]+1,{buttons:1,button:'left'});
  await until('o.captured===0');
  await up(cover);
  await ok('restore',{key:'duringDrag'});
  await until('o.captured===0 && o.actions===0');
  await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  const touch=(type,points)=>p.cdp('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y],id)=>({x,y,id}))});
  await touch('touchStart',[cover]);
  await until('o.captured===1');
  await touch('touchStart',[cover,rear]);
  const tip=rear.map((v,i)=>Math.round(cover[i]+(v-cover[i])*1.35));
  await touch('touchMove',[cover,tip]);
  await until('o.cameraEye[2]<7.1');
  assert.equal((await state()).outputs.captured,1);
  await touch('touchCancel',[]);
  await until('o.captured===0 && o.actions===0');
  await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:false});
  await p.key('KeyR',true);await p.key('KeyR',false);
  await until('o.cameraEye[2]>7.1 && o.cameraSettled');
  await down(cover);await up(cover);
  await down(cover,2);await up(cover,2);
  await until('o.activePart===1 && o.actions===2');
  await p.key('KeyR',true);await p.key('KeyR',false);
  await until('o.activePart===0 && o.positions[0]<.361');
  await p.mouse('mouseWheel',20,175,{deltaY:-160,deltaX:0});
  await until('o.cameraEye[2]<7.1');
  await ok('reset');
  await ok('jump',{key:'open',at:6.72});
  await ok('pause');
  await ok('set',{changes:{rpm:0},units:{rpm:'rpm'}});
  // Pausing narration does not freeze the independent camera spring.
  // Snapshot only after all four springs have reached their exact targets.
  await until('o.positions[1]>.97 && o.velocities.every(v=>v===0) && o.cameraSettled');
  await ok('focus',{key:'gear'});
  await ok('select',{key:'gear'});
  await ok('save',{key:'maintenance'});
  const before=await state();
  await ok('resume');
  assert.ok(await p.until("observed.some(e=>e.origin==='frame'&&e.previous['values.explode']!==e.current['values.explode'])"));
  await p.ev('stopWatch();true');
  await until('s.chapter==="service"');
  await ok('pause');
  const directEvents=await p.ev('wl.io.events()');
  assert.equal(directEvents.filter(e=>e.type==='enter'&&e.id==='service').length,1);
  await ok('restore',{key:'maintenance'});
  await ok('fork',{key:'branch',from:'maintenance'});
  await ok('claim',{key:'explode'});
  await ok('grant',{key:'explode'});
  assert.equal((await issue('set',{source:'ai',changes:{explode:.2}})).code,'CONFLICT');
  const invalid=await issue('set',{changes:{zoom:2,isolate:4},units:{zoom:'x'}});
  assert.equal(invalid.status,'rejected');
  assert.equal((await state()).values.zoom,1);
  await ok('set',{changes:{zoom:1.35,azimuth:.18,isolate:2,travel:.7,finish:2,explode:.75},
    units:{zoom:'x',azimuth:'rad'}});
  await until('o.positions[1]>1.8 && o.massKg<.6 && s.branch==="branch"');
  const modified=await state();
  assert.notDeepEqual(modified.outputs.cameraEye,before.outputs.cameraEye);
  assert.ok(modified.outputs.clearance>=-1e-6);
  await ok('release',{key:'explode'});
  await ok('switch',{key:'main'});
  const original=await state();
  for(const k of ['branch','chapter','time','selected','focus','owners','values','tracks'])
    assert.deepEqual(original[k],before[k],k);
  assert.deepEqual(original.outputs.positions,before.outputs.positions);
  await ok('restore',{key:'maintenance'});
  const restored=await state();
  assert.deepEqual(restored.outputs.cameraEye,before.outputs.cameraEye);
  assert.deepEqual(restored.branches,['main']);
  assert.equal(restored.owners.explode,'auto');
  await ok('resume');
  await until('s.chapter==="service"');
  await ok('pause');
  assert.deepEqual(await p.ev('wl.io.events()'),directEvents);
  assert.deepEqual(p.errors(),[]);
});
