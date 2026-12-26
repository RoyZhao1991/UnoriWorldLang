import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {crc32,deflateSync} from 'node:zlib';
import {launch} from './browser.mjs';
import {ROOT,overlay} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

// A generated RGB cube slice, never a screenshot. Every channel visits all 256 codes.
function chart(c){
  function chunk(type,data){
    const x=Buffer.alloc(data.length+12);
    x.writeUInt32BE(data.length);x.write(type,4);data.copy(x,8);
    x.writeUInt32BE(crc32(x.subarray(4,-4)),x.length-4);
    return x;
  }
  const h=Buffer.alloc(13);
  h.writeUInt32BE(16);h.writeUInt32BE(16,4);h[8]=8;h[9]=c===3?2:6;
  const rows=[];
  for(let y=0;y<16;y++){
    rows.push(0);
    for(let x=0;x<16;x++){
      const v=y*16+x;
      rows.push(v,255-v,(v*13)%256);
      if(c===4)rows.push(128);
    }
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',h),chunk('IDAT',deflateSync(Buffer.from(rows))),chunk('IEND',Buffer.alloc(0))]);
}
const panel=`use s from "std/stock"
texture Chart from "chart.png" nearest
material Screen display {
  varying(v){return vec4(v.uv,0.0,1.0)}
  surface(f){
    let p=sample2d(Chart,f.attr.xy)
    return Surface{albedo:p.xyz,normal:f.normal,opacity:p.w}
  }
}
world {place s.Panel with Screen at translate(vec3(0.0))}
on view(_a){
  camera {eye:vec3(0.0,0.0,0.5),look:vec3(0.0),fov:90deg}
  grade {exposure:4.0,bloom:0.28}
  text(vec2(10.0),28.0,vec4(1.0),LEFT,"UI")
}`;

async function lab(t){
  const folder=mkdtempSync(join(tmpdir(),'wl-surfaces-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const b=await launch({developer:false,width:320,height:320});
  t.after(()=>b.close());
  async function open(name,html,w=320,h=320){
    const path=join(folder,name+'.html');
    writeFileSync(path,html);
    const p=await b.page(pathToFileURL(path).href+'?manual=1&size='+w+'x'+h);
    await p.ready(25000);
    return p;
  }
  return {folder,open};
}
async function clean(p){
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  assert.deepEqual(p.errors(),[]);
}

test('colour chart, alpha, coverage behind glass, depth, pass pruning and offline image validation',async t=>{
  const {folder,open}=await lab(t);
  const file=join(folder,'panel.wl'),asset=join(folder,'chart.png');
  function pack(code){
    writeFileSync(file,code);
    return webPage(compile(file,{portable:true}));
  }
  writeFileSync(asset,chart(3).subarray(0,48));
  assert.throws(()=>pack(panel),/import texture/);
  writeFileSync(asset,chart(3));
  const direct=pack(panel);
  const mixed=pack(panel+`
input block:bool=false
input glass:bool=false
material Occluder {surface(f){return Surface{albedo:vec3(0.0),normal:f.normal,unlit:true,glow:vec3(0.0)}}}
material Glaze blend {surface(f){return Surface{albedo:vec3(0.0),normal:f.normal,unlit:true,opacity:0.5}}}
on view(_b){
  if block {draw s.Panel with Occluder at Transform{pos:vec3(0.0,0.0,0.2),scale:vec3(0.2,0.2,1.0)}}
  if glass {draw s.Panel with Glaze at translate(vec3(0.0,0.05,0.1))}
}`);
  writeFileSync(asset,chart(4));
  const alpha=pack('program "alpha" {transparent:true}\n'+panel.replace('display {','display blend {'));
  rmSync(asset); // The original file cannot be loaded by the page.
  for(const [name,html] of Object.entries({direct,mixed,alpha})){
    const p=await open(name,html);
    const metrics=await p.ev(`(async()=>{
      const a=await wl.pixels(),S=320;
      let max=0,sum=0;
      for(let i=0;i<256;i++){
        const j=4*((Math.floor(i/16)*20+10)*S+(i%16)*20+10);
        for(const [n,v] of [i,255-i,(13*i)%256].entries()){
          const e=Math.abs(a[j+n]-Math.round(v*a[j+3]/255));max=Math.max(max,e);sum+=e;
        }
      }
      return {max,mae:sum/768,alpha:a[3],mode:wl.renderer.output,hud:document.querySelector('#hud').textContent};
    })()`);
    t.diagnostic(JSON.stringify({name,...metrics}));
    assert.ok(metrics.max<=1);assert.equal(metrics.hud,'UI');
    assert.equal(metrics.alpha,name==='alpha'?128:255);
    assert.equal(metrics.mode,name==='mixed'?'mixed':'direct');
    if(name==='mixed'){
      const samples=await p.ev(`(async()=>{
        const at=async opts=>{wl.io.write(opts);const x=await wl.pixels();return x[4*(320*170+170)]};
        return [await at({}),await at({glass:true}),await at({block:true}),await at({block:false,glass:false})];
      })()`);
      assert.ok(samples[1]<samples[0]-15 && samples[1]>30,JSON.stringify(samples));
      assert.ok(samples[2]<3);assert.equal(samples[0],samples[3]);
    }else if(name==='direct'){
      const sizes=await p.ev(`(async()=>{
        const sizes=[],orig=GPUDevice.prototype.createTexture;
        GPUDevice.prototype.createTexture=function(o){sizes.push([o.format,...o.size]);return orig.call(this,o)};
        try{await wl.restart();wl.frame(0);await wl.renderer.device.queue.onSubmittedWorkDone();}
        finally{GPUDevice.prototype.createTexture=orig;}
        return sizes;
      })()`);
      assert.equal(sizes.length,2,JSON.stringify(sizes));
      assert.ok(sizes.some(([format])=>format==='depth32float'));
    }
    await clean(p);
  }
});

test('shared paint targets, independent updates, external frames, visibility and teardown',async t=>{
  const {open}=await lab(t);
  const p=await open('street',webPage(compile(join(ROOT,'examples/tides/main.wl'),{portable:true})),768,432);
  const stats=await p.ev(`(async()=>{
    const out=[],read=()=>out.push(Object.values(wl.textures.stats).map(t=>t.uploads));
    await wl.pixels();read();wl.step(12);await wl.pixels();read();
    wl.step(20);await wl.pixels();read();
    const key=wl.prog.meta.keys.Space;
    wl.push('key',key,1);wl.step(120);await wl.pixels();read();
    const sum=a=>a.reduce((t,x)=>t+x,0);
    const off=sum(await wl.pixels());
    const g=wl.prog.meta.keys.KeyG;wl.push('key',g,1);wl.step(1);
    const on=sum(await wl.pixels());
    const canvas=new OffscreenCanvas(960,540),ctx=canvas.getContext('2d');
    ctx.fillStyle='#e13202';ctx.fillRect(0,0,960,540);
    const video=new VideoFrame(canvas,{timestamp:0});
    wl.textures.update('Feed',video);video.close();
    const frame=sum(await wl.pixels());read();
    wl.textures.clear('Feed');
    const restored=sum(await wl.pixels());read();
    let rejected=0;
    for(const [key,src] of [['Feed',document.querySelector('#gpu')],['Ocean',canvas],['Feed',new Uint8Array(3)]]){
      try{wl.textures.update(key,src)}catch{rejected++}
    }
    const bank=wl.textures;
    const total=Object.values(bank.stats).reduce((a,s)=>a+s.bytes,0);
    await wl.restart();wl.frame(0);
    const freed=Object.values(bank.stats).every(s=>s.bytes===0);
    return {out,total,off,on,frame,restored,rejected,freed};
  })()`);
  t.diagnostic(JSON.stringify(stats));
  assert.deepEqual(stats.out,[[1,1,0],[2,1,0],[3,2,0],[3,2,0],[3,2,1],[3,2,2]]);
  assert.notEqual(stats.off,stats.on);assert.notEqual(stats.frame,stats.on);assert.equal(stats.on,stats.restored);
  assert.ok(stats.freed&&stats.total>0);assert.equal(stats.rejected,3);await clean(p);

  const path=join(ROOT,'mem/hidden.wl');
  const hidden=`use s from "std/stock"
input visible:bool=false
texture Code[12,12] { rect(vec2(0.0),vec2(12.0),vec4(1.0),0.0) }
texture Source[2,2] linear nearest
material Sign display { surface(f){
  let c=sample2d(Source,f.uv)
  return Surface{albedo:mix(sample2d(Code,f.uv).xyz,c.xyz,c.w),normal:f.normal} } }
on view(_a) {
 camera {eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}
 draw s.Panel with Sign at translate(vec3(if visible {0.0} else {100.0},0.0,0.0))
}`;
  const view=await open('hidden',webPage(compile(path,{readFile:overlay({[path]:hidden})})));
  const counts=await view.ev(`(async()=>{
    const info=()=>Object.values(wl.textures.stats).map(x=>x.uploads);
    for(let i=1;i<=9;i++)wl.textures.update('Source',new Uint8Array([128,0,i,255,128,0,i,255,128,0,i,255,128,0,i,255]));
    await wl.pixels();const hidden=info();
    wl.io.write({visible:true});
    const color=(await wl.pixels()).slice(4*(160*320+160),4*(160*320+160)+4);
    await wl.pixels();
    return [hidden,info(),[...color]];
  })()`);
  assert.deepEqual(counts.slice(0,2),[[0,0],[1,1]]);assert.ok(Math.abs(counts[2][0]-188)<=1);
  assert.ok(Math.abs(counts[2][2]-53)<=1);
  await clean(view);
});

test('standalone pages work offline, with live controls and no uploads while paused',async t=>{
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  for(const [name,mode] of [['tides','mixed'],['gauge','direct']]){
    const p=await b.page('about:blank');
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await p.cdp('Page.navigate',{url:pathToFileURL(join(ROOT,'examples',name,'index.html')).href});
    await p.ready(30000);
    assert.equal(await p.ev('wl.renderer.output'),mode);
    const tap=async key=>{await p.key(key,true);await p.key(key,false);};
    const pos=()=>p.ev('[wl.state("main.azimuth"),wl.state("main.distanceTo"),wl.state("main.glass")]');
    const uploads=()=>p.ev('Object.values(wl.textures.stats).map(s=>s.uploads)');
    assert.ok(await p.until('wl.state("main.elapsed")>.5'));
    await tap('Space');
    assert.ok(await p.until('wl.state("main.paused")'));
    const frozen=await uploads();
    await b.wait(240);
    if(name==='tides'){
      const [angle,distance,glass]=await pos();
      await p.mouse('mousePressed',680,370,{button:'left',buttons:1,clickCount:1});
      await p.mouse('mouseMoved',475,370,{button:'left',buttons:1});
      await p.mouse('mouseReleased',475,370,{button:'left',clickCount:1});
      await p.mouse('mouseWheel',475,370,{deltaX:0,deltaY:-85});
      await tap('KeyG');
      assert.ok(await p.until('!wl.state("main.glass")'));
      const [turned,zoomed,open]=await pos();
      assert.ok(turned>angle&&zoomed<distance&&open!==glass);
      await tap('KeyH');
      assert.ok(await p.until('!document.querySelector("svg").textContent'));
    }
    assert.deepEqual(await uploads(),frozen);
    await tap('Space');
    assert.ok(await p.until(`Object.values(wl.textures.stats)[0].uploads>${frozen[0]}`));
    if(name==='tides'){
      await tap('KeyR');
      assert.ok(await p.until('wl.state("main.glass")&&wl.state("main.show")'));
    }
    await clean(p);
    await p.close();
  }
});
