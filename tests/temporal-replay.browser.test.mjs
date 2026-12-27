import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch,diff} from './browser.mjs';
import {overlay} from './util.mjs';

// Odd dimensions force a WebGPU copy row with padding. Render real .wl
// geometry including one static and two dynamic instances and a moving eye.
async function open(t,variant){
  const dir=mkdtempSync(join(tmpdir(),'wl-replay-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:317,height:179,developer:false});t.after(()=>b.close());
  const source=new URL('temporal-replay.wl',import.meta.url).pathname;
  const c=compile(source,{portable:true,...(variant?{readFile:overlay({[source]:variant})}:{})});
  const file=join(dir,'replay.html');
  writeFileSync(file,webPage(c));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=317x179');
  await p.ready(40000);await p.settle();
  p.record=async(n,stepFirst=true)=>{
    const pixels=[];
    for(let j=0;j<n;j++){
      if(j||stepFirst)await p.ev('wl.step(1);true');
      pixels.push(await p.pixels());
    }
    return pixels;
  };
  p.done=async()=>{
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
    assert.deepEqual(p.errors(),[]);await p.close();
  };
  return p;
}

test('10.04 one HDR history frame reproduces camera, jitter and rigid motion without per-frame downloads',async t=>{
  const p=await open(t);
  await p.record(9);
  assert.equal(await p.ev('wl.world.cinema.stats.historyDownloads'),0);
  const state=await p.ev(`(async()=>{
    window.snap=await wl.world.snapshot();
    const c=wl.world.cinema,t=snap.cinema.temporal;
    return {w:t.w,h:t.h,age:t.age,next:t.next,image:t.image.length,poses:t.poses.length,
      slots:t.slots,
      bytes:c.stats.historyBytes,reads:c.stats.historyDownloads};
  })()`);
  t.diagnostic(JSON.stringify(state));
  assert.equal(state.w,317);assert.equal(state.h,179);
  assert.equal(state.image,317*179*8);assert.equal(state.slots,2);assert.equal(state.poses,3*64);
  assert.equal(state.reads,1);assert.equal(state.bytes,state.poses+state.image);
  const expected=await p.record(10);
  assert.ok(diff(expected[0],expected.at(-1)).pctOver16>1);
  const bad=await p.ev(`(()=>{
    const before=wl.hash(),t=snap.cinema.temporal;
    let failed=0;
    for(const delta of [{jitter:[NaN,0]},{age:0},{next:1-t.next},{poses:new Uint8Array(3)},
      {image:new Uint8Array(1)},{w:0},{time:Infinity},{slots:t.slots+1}]){
      try{wl.world.restore({...snap,cinema:{...snap.cinema,temporal:{...t,...delta}}});}
      catch(e){if(e.message.includes('Invalid temporal checkpoint')&&before===wl.hash())failed++;}
    }
    return failed;
  })()`);
  assert.equal(bad,8);
  const clone=await p.ev(`(async()=>{
    wl.world.restore(structuredClone(snap));
    const t=snap.cinema.temporal,copy=(await wl.world.snapshot()).cinema.temporal;
    return [t.image.every((v,i)=>v===copy.image[i]),t.poses.every((v,i)=>v===copy.poses[i]),
      t.age===copy.age,t.next===copy.next];
  })()`);
  assert.deepEqual(clone,[true,true,true,true]);
  const replay=await p.record(10);
  const errors=replay.map((a,i)=>diff(a,expected[i]).max);
  t.diagnostic(JSON.stringify({maxChannelErrors:errors}));
  assert.deepEqual(errors,new Array(10).fill(0));
  assert.ok(replay.every((a,i)=>a.equals(expected[i])));
  await p.ev('wl.world.restore(snap);wl.world.cinema.load(wl.world.cinema.save());true');
  const control=(await p.record(1))[0];
  const difference=diff(control,expected[0]);
  assert.ok(difference.max>15);t.diagnostic(JSON.stringify({resetControl:difference}));
  await p.done();
});

test('10.04 keyboard-authored checkpoints preserve the first post-restore view and the following sequence',async t=>{
  const p=await open(t);
  await p.record(6);
  async function key(code){
    await p.key(code,true);await p.key(code,false);
    await p.ev('wl.step(1)');
  }
  await key('KeyS');
  const step=await p.ev('wl.io.read().stepNumber');
  const expected=await p.record(7,false);
  await key('KeyR');assert.equal(await p.ev('wl.io.read().stepNumber'),step);
  const replay=await p.record(7,false);
  assert.deepEqual(replay.map((a,i)=>diff(a,expected[i]).max),new Array(7).fill(0));
  assert.ok(replay.every((a,i)=>a.equals(expected[i])));
  await p.done();
});

test('10.04 shutter saves only transforms, disabled temporal controls save none and resizing rejects stale history',async t=>{
  const p=await open(t);
  await p.ev('wl.world.cinema.set({taa:0});wl.world.cinema.reset();true');
  await p.record(3);
  assert.deepEqual(await p.ev(`(async()=>{
    window.snap=await wl.world.snapshot();
    return [!!snap.cinema.temporal.poses,!!snap.cinema.temporal.image];
  })()`),[true,false]);
  const expected=await p.record(3);
  await p.ev('wl.world.restore(snap);true');
  const replay=await p.record(3);
  assert.ok(replay.every((a,i)=>a.equals(expected[i])));
  await p.ev('wl.world.cinema.set({shutter:0});true');
  assert.deepEqual(await p.ev(`(async()=>{
    const c=wl.world.cinema,n=c.stats.historyDownloads,s=(await wl.world.snapshot()).cinema;
    return [!!s.temporal,c.stats.historyDownloads-n,!!c.save().temporal];
  })()`),[false,0,false]);
  await p.ev("document.querySelector('canvas').width=315;true");
  await p.pixels();
  assert.deepEqual(await p.ev(`wl.world.restore(snap);[wl.world.cinema.stats.historyDrops,wl.world.cinema.stats.restoredHistory]`),[1,0]);
  await p.done();
});

test('10.04 a static scene stores no dynamic poses and newly appearing slots cannot inherit future motion',async t=>{
  const p=await open(t,code=>code.replace(/^  draw .*$/gm,line=>'  if stepNumber>=6 {'+line.trim()+'}'));
  await p.record(4);
  const saved=await p.ev(`(async()=>{
    window.snap=await wl.world.snapshot();
    return [snap.cinema.temporal.slots,snap.cinema.temporal.poses.byteLength];
  })()`);
  assert.deepEqual(saved,[0,64]);
  const baseline=await p.record(6);
  assert.equal(await p.ev('wl.world.snapshot().then(s=>s.cinema.temporal.slots)'),2);
  await p.ev('wl.world.restore(snap);true');
  const replay=await p.record(6);
  assert.deepEqual(replay.map((img,i)=>diff(img,baseline[i]).max),[0,0,0,0,0,0]);
  assert.ok(replay.every((a,i)=>a.equals(baseline[i])));
  await p.done();
});

for(const resize of [false,true])test('10.04 dormant poses are cleared after restore with '+(resize?'mismatched dimensions':'no temporal image or poses'),async t=>{
  const p=await open(t,code=>code.replace(/^  draw .*$/gm,line=>'  if stepNumber>=6 {'+line.trim()+'}'));
  await p.record(4);
  if(!resize)await p.ev('wl.world.cinema.set({taa:0,shutter:0});true');
  const hasHistory=await p.ev('wl.world.snapshot().then(s=>{window.saved=s;return !!s.cinema.temporal;})');
  assert.equal(hasHistory,resize);
  if(resize){
    await p.ev("document.querySelector('canvas').width=315;true");
    await p.pixels();
  }
  await p.ev('wl.world.cinema.set({taa:0,shutter:1});wl.world.cinema.reset();true');
  const expected=await p.record(6);
  const slots=()=>p.ev('wl.world.snapshot().then(s=>s.cinema.temporal.slots)');
  assert.equal(await slots(),2);
  const dropped=await p.ev(`(()=>{
    const c=wl.world.cinema,n=c.stats.historyDrops;
    wl.world.restore(saved);
    c.set({taa:0,shutter:1});
    return c.stats.historyDrops-n;
  })()`);
  assert.equal(dropped,Number(resize));
  // Step 5 has no dynamic draws. On step 6 the two slots return with
  // shutter enabled, so stale transforms would generate a visible trail.
  const replay=await p.record(1);
  const dormant=await slots();
  replay.push(...await p.record(5));
  const errors=replay.map((img,i)=>diff(img,expected[i]).max);
  t.diagnostic(JSON.stringify({resize,dormant,errors}));
  assert.equal(dormant,0);
  assert.ok(replay.every((img,i)=>img.equals(expected[i])));
  await p.done();
});

test('10.04 invalid cinematic coordinates cannot partially rewind the world',async t=>{
  const p=await open(t);
  await p.record(3);
  await p.ev(`(async()=>{
    const c=wl.world.cinema;
    c.lights([{position:[0,1,2],radius:3,color:[0.5,0,0]}]);
    c.geometry([{positions:new Float32Array([0,0,0,1,0,0,0,1,0]),indices:new Uint16Array([0,1,2]),
      radiance:[1,0,0],offset:[1,0,0]}]);
    window.saved=await wl.world.snapshot();
    c.set({exposure:-1});
  })()`);
  await p.record(2);
  const checks=await p.ev(`(()=>{
    const c=wl.world.cinema;
    const current=()=>JSON.stringify([wl.io.read(),wl.hash(),c.save(),c.stats.history,c.stats.lightUploads,c.stats.rayBuilds]);
    const before=current();
    return [
      d=>d.list[0].position[1]=NaN,
      d=>d.list[0].radius=Number.MAX_VALUE,
      d=>d.list[0].color[2]=-1,
      d=>d.objects[0].positions[0]=Infinity,
      d=>d.objects[0].offset[1]=1e15,
      d=>d.objects[0].indices[1]=3,
      d=>d.objects[0].radiance[2]=NaN,
      d=>new DataView(d.temporal.poses.buffer).setFloat32(0,NaN,true),
      d=>new DataView(d.temporal.poses.buffer).setFloat32(64,Infinity,true)
    ].map(corrupt=>{
      const bad=structuredClone(saved);
      corrupt(bad.cinema);
      try{wl.world.restore(bad);return 'accepted';}
      catch(e){return before===current()?e.message:'state changed';}
    });
  })()`);
  for(const result of checks)assert.match(result,/Invalid (cinema (light|geometry)|temporal) checkpoint/);
  assert.equal(await p.ev('wl.world.restore(saved);wl.io.read().stepNumber'),3);
  await p.pixels();
  await p.done();
});

test('10.04 snapshots without temporal history still require complete cinema controls',async t=>{
  const p=await open(t);
  await p.ev('wl.world.cinema.set({taa:0,shutter:0,exposure:.25});true');
  await p.key('KeyS',true);await p.key('KeyS',false);
  await p.ev('wl.step(1)');
  const frame=await p.pixels();
  assert.deepEqual(await p.ev(`(async()=>{
    window.saved=await wl.world.snapshot();
    wl.world.cinema.set({exposure:-1});
    return [!!saved.cinema,!!saved.checkpoint.cinema,!!saved.cinema.temporal];
  })()`),[true,true,false]);
  await p.record(2);
  const errors=await p.ev(`(()=>{
    const c=wl.world.cinema;
    const state=()=>JSON.stringify([wl.io.read(),wl.hash(),c.save(),c.stats.history,c.stats.rayBuilds]);
    const before=state();
    return [
      v=>delete v.cinema,
      v=>v.cinema=null,
      v=>delete v.cinema.patch.exposure,
      v=>delete v.checkpoint.cinema,
      v=>delete v.checkpoint.cinema.patch.taa
    ].map(edit=>{
      const bad=structuredClone(saved);
      edit(bad);
      try{wl.world.restore(bad);return 'accepted';}
      catch(e){return state()===before?e.message:'mutated';}
    });
  })()`);
  assert.deepEqual(errors,Array(5).fill('Invalid cinema controls'));
  assert.equal(await p.ev('wl.world.restore(saved);wl.world.cinema.save().patch.exposure'),.25);
  assert.deepEqual(await p.pixels(),frame);
  await p.done();
});

test('10.04 a world without cinema rejects unexpected controls before any rollback',async t=>{
  const p=await open(t,source=>source.replace(/^cinema .*$/m,''));
  await p.record(2);
  await p.ev('wl.world.snapshot().then(s=>{window.saved=s;})');
  await p.record(2);
  await assert.rejects(p.ev('wl.world.restore({...saved,cinema:{}})'),/Unexpected cinema checkpoint/);
  assert.equal(await p.ev('wl.io.read().stepNumber'),4);
  assert.equal(await p.ev('wl.world.restore(saved);wl.io.read().stepNumber'),2);
  await p.done();
});
