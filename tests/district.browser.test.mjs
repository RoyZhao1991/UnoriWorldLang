import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,diff} from './browser.mjs';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

const width=640,height=360;
test('V05 offline city route, structural replacement, lighting, optical media and shared lettering / particle finish',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-district-')), file=join(dir,'district.html');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const c=compile(join(ROOT,'examples/district/main.wl'),{portable:true});
  writeFileSync(file,webPage(c));
  const browser=await launch({width,height,developer:false});
  t.after(()=>browser.close());
  const p=await browser.page('about:blank');
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await p.cdp('Page.navigate',{url:pathToFileURL(file).href+'?manual=1&size=640x360'});
  await p.ready();
  await p.ev(`window.counter=0;window.sendDistrict=(action,args={})=>{
    const {branch,revision,generation}=wl.io.state(),meta=wl.io.describe().capabilities.controls;
    const units=Object.fromEntries(Object.keys(args.changes||{}).map(k=>[k,meta[k]?.unit]));
    const r=wl.io.command({id:'scene-'+(++counter),action,...args,branch,revision,generation,units,source:'user',expires:Date.now()+5000});
    if(r.status==='applied')wl.step(1);
    return [r.status,r.reason];
  }`);
  const send=async(action,args={})=>{
    const [status,reason]=await p.ev('sendDistrict('+JSON.stringify(action)+','+JSON.stringify(args)+')');
    assert.equal(status,'applied',reason);
  };
  const set=changes=>send('set',{changes});
  const shot=async changes=>{
    if(changes)await set(changes);
    return p.pixels();
  };
  await set({moving:false,labels:false,hour:.52});
  await p.settle();
  const start=await shot();
  await send('select',{key:'sunshade'});
  const old=await p.ev('wl.io.state().values');
  const invalid=await p.ev("sendDistrict('set',{changes:{floors:8,span:6.99}})");
  assert.equal(invalid[0],'rejected');
  assert.deepEqual(await p.ev('wl.io.state().values'),old);
  const tall=await shot({floors:8,rise:4.2,span:8.2});
  const swap=await shot({screenType:1});
  assert.ok(diff(start,tall).pctOver16>1);
  assert.ok(diff(tall,swap).pctOver16>.2);
  assert.equal(await p.ev('wl.io.state().selected'),'sunshade');
  const restored=await shot({floors:6,rise:3.9,span:7.3,screenType:0});
  assert.ok(diff(start,restored).meanAbs<.25);
  const night=await shot({hour:1}),day=await shot({hour:0});
  assert.ok(diff(day,night).pctOver16>35);
  await set({labels:true});
  const routePixels=[];
  const data=[];
  for(const key of ['bay','terrace','foyer','detail']){
    await send('jump',{key});
    await p.settle();
    routePixels.push(await shot());
    const at=await p.ev(`(async()=>{
      const {outputs}=wl.io.state(),stats=wl.stats();
      const device=wl.renderer.device;
      const timings=[];
      for(let j=0;j<12;j++){
        const t=performance.now();
        sendDistrict('set',{changes:{look:(j%6)*.002}});
        wl.frame(0);await device.queue.onSubmittedWorkDone();
        timings.push(performance.now()-t)
      }
      timings.sort((a,b)=>a-b);
      const round=x=>Math.round(x*100)/100;
      return {chapter:wl.io.state().chapter,eye:outputs.eye,annotation:outputs.visibleLabel,...stats.views[0],
        trianglesTotal:stats.triangles,medianMs:round(timings[6]),maxMs:round(timings[11])};
    })()`);
    assert.equal(at.chapter,key);
    assert.ok(at.triangles>0&&at.triangles<=650000);
    data.push(at);
    await set({look:0});
  }
  t.diagnostic('V05 '+JSON.stringify(data));
  assert.ok(data[0].instances>data[3].instances);
  assert.deepEqual(data.map(d=>d.annotation),[true,false,true,true]);
  const drift=[];
  for(let i=3;i>=0;i--){
    await send('jump',{key:data[i].chapter});
    await p.settle();
    drift.push(diff(routePixels[i],await shot()).meanAbs);
  }
  assert.ok(Math.max(...drift)<.35,JSON.stringify(drift));
  const memory=await p.ev(`(async()=>{
    const rows=[];
    for(let round=0;round<4;round++){
      for(let i=0;i<8;i++){
        sendDistrict('set',{changes:{floors:i%2?6:8,screenType:i%2,rise:i%2?3.9:4.3}});
        wl.frame(0);await wl.renderer.device.queue.onSubmittedWorkDone();
      }
      rows.push({...wl.renderer.geometry});
    }
    return rows;
  })()`);
  assert.equal(memory.at(-1).capacity,memory.at(-2).capacity);
  t.diagnostic('route repeat mean absolute pixel delta '+JSON.stringify(drift)+' GPU arena bytes '+memory.map(x=>x.capacity));
  await send('jump',{key:'detail'});
  await set({floors:6,rise:3.9,screenType:0,labels:false,hour:.84,kind:0,target:14,fraction:0,physics:0});
  await p.settle();
  const metal=await shot(),half=await shot({fraction:.5}),glow=await shot({fraction:1});
  assert.ok(diff(metal,half).pctOver16>1);
  assert.ok(diff(half,glow).pctOver16>.1);
  // Three disjoint projected regions. The outer left bead is clear of both
  // the model and the clear sphere. HUD is disabled during the measurement.
  function changed(x0,y0,x1,y1){
    let hit=0;
    for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++){
      const i=4*(x+y*width);
      if(Math.abs(metal[i+1]-glow[i+1])>24)hit++;
    }
    return hit;
  }
  const pixels={model:changed(263,80,375,230),text:changed(272,278,368,319),beads:changed(184,148,233,207)};
  t.diagnostic('03-A5 '+JSON.stringify(pixels));
  assert.ok(pixels.model>750&&pixels.text>15&&pixels.beads>4);
  const clear=await shot({fraction:0,frosted:false,thickness:.03});
  const frost=await shot({frosted:true,thickness:.4});
  assert.ok(diff(clear,frost).pctOver16>.05);
  const dark=await shot({lamps:false});
  assert.ok(diff(frost,dark).pctOver16>2);
  await set({lamps:true});
  const appearances=[metal];
  for(let kind=1;kind<15;kind++) {
    const sample=await shot({kind});
    assert.ok(diff(appearances.at(-1),sample).pctOver16>.2,'material '+kind);
    appearances.push(sample);
  }
  const repeat=await shot({kind:0,frosted:false,thickness:.1});
  assert.ok(diff(metal,repeat).meanAbs<.25);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
});
