import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {crc32,deflateSync} from 'node:zlib';
import {launch} from './browser.mjs';
import {ROOT,overlay,mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {catalog} from '../src/catalog.mjs';
import {webPage} from '../src/web.mjs';

function chunk(type,data){
  const x=Buffer.alloc(data.length+12);
  x.writeUInt32BE(data.length);x.write(type,4);data.copy(x,8);
  x.writeUInt32BE(crc32(x.subarray(4,-4)),x.length-4);
  return x;
}

function pngFixture(w,h,channels,depth,rows){
  const header=Buffer.alloc(13);
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);
  header[8]=depth;header[9]=({1:0,3:2,4:6})[channels];
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from(rows))),chunk('IEND',Buffer.alloc(0))]);
}

// A generated RGB cube slice, never a screenshot. Every channel visits all 256 codes.
function chart(c){
  const rows=[];
  for(let y=0;y<16;y++){
    rows.push(0);
    for(let x=0;x<16;x++){
      const v=y*16+x;
      rows.push(v,255-v,(v*13)%256);
      if(c===4)rows.push(128);
    }
  }
  return pngFixture(16,16,c,8,rows);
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
    // Static surface maps may precede the paint targets in the link order.
    const maps=wl.prog.meta.textures.filter(t=>t.kind==='image').map(t=>t.name);
    const out=[],images=[],read=()=>{
      const stats=wl.textures.stats;
      out.push(['Ocean','Gauge','Feed'].map(name=>stats[name].uploads));
      images.push(maps.map(name=>stats[name].uploads));
    };
    await wl.pixels();read();wl.step(12);await wl.pixels();read();
    wl.step(20);await wl.pixels();read();
    const key=wl.prog.meta.keys.Space;
    wl.push('key',key,1);wl.step(120);await wl.pixels();read();
    const sum=a=>a.reduce((t,x)=>t+x,0);
    const off=sum(await wl.pixels());
    const tex=wl.textures.stats.Feed,unused=tex.bytes;
    const g=wl.prog.meta.keys.KeyG;wl.push('key',g,1);wl.step(1);
    const on=sum(await wl.pixels());
    const canvas=new OffscreenCanvas(960,540),ctx=canvas.getContext('2d');
    ctx.fillStyle='#e13202';ctx.fillRect(0,0,960,540);
    const video=new VideoFrame(canvas,{timestamp:0});
    wl.textures.update('Feed',video);video.close();
    const frame=sum(await wl.pixels());read();
    const allocated=tex.bytes,sent=tex.uploadedBytes;
    wl.textures.clear('Feed');
    const restored=sum(await wl.pixels());read();
    let rejected=0;
    for(const [key,src] of [['Feed',document.querySelector('#gpu')],['Ocean',canvas],['Feed',new Uint8Array(3)]]){
      try{wl.textures.update(key,src)}catch{rejected++}
    }
    const bank=wl.textures;
    const clearState=[tex.bytes,tex.uploadedBytes];
    const total=Object.values(bank.stats).reduce((a,s)=>a+s.bytes,0);
    await wl.restart();wl.frame(0);
    const freed=Object.values(bank.stats).every(s=>s.bytes===0);
    return {out,images,total,off,on,frame,restored,rejected,freed,unused,allocated,sent,cleared:clearState};
  })()`);
  t.diagnostic(JSON.stringify(stats));
  assert.equal(stats.unused,0);
  assert.ok(stats.images[0].length>0 && stats.images[0].every(n=>n===1));
  for(const counts of stats.images)assert.deepEqual(counts,stats.images[0]);
  assert.ok(stats.allocated>=960*540*4);
  assert.deepEqual(stats.cleared,[0,stats.sent]);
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
    const data=new Uint8ClampedArray(16);
    for(let i=1;i<=9;i++){
      for(let j=0;j<16;j+=4)data.set([128,0,i,255],j);
      wl.textures.update('Source',data);
      data.fill(0);
    }
    await wl.pixels();const hidden=info();
    const bytes=()=>Object.values(wl.textures.stats).map(x=>x.bytes);
    const before=bytes();
    wl.io.write({visible:true});
    const color=(await wl.pixels()).slice(4*(160*320+160),4*(160*320+160)+4);
    await wl.pixels();
    return [hidden,info(),[...color],before,bytes()];
  })()`);
  assert.deepEqual(counts[3],[0,0]);
  assert.ok(counts[4].every(n=>n>0));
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
    const clock=name==='tides'?'Ocean':'Face';
    const uploads=()=>p.ev('Object.fromEntries(Object.entries(wl.textures.stats).map(([k,s])=>[k,s.uploads]))');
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
    assert.ok(await p.until(`wl.textures.stats.${clock}.uploads>${frozen[clock]}`));
    if(name==='tides'){
      await tap('KeyR');
      assert.ok(await p.until('wl.state("main.glass")&&wl.state("main.show")'));
    }
    await clean(p);
    await p.close();
  }
});

test('resident vectors preserve paint order, update native text only on change and release resources',async t=>{
  const {open}=await lab(t);
  const path=join(ROOT,'mem/vector.wl');
  const source=`use s from "std/stock"
input shift:f32=0.0
input shiftX:f32=0.0
input caption:i32=2
input opaque:bool=true
texture Signal[320,320] {
 rect(vec2(0.0),vec2(320.0),vec4(0.0,0.0,1.0,if opaque {1.0} else {0.5}),0.0)
 circle(vec2(92.0,92.0),38.0,vec4(1.0,0.0,0.0,1.0))
 curve(vec2(20.0,167.0),vec2(115.0,157.0+shift),vec2(173.0,177.0+shift),vec2(300.0,167.0),8.0,vec4(1.0))
 text(vec2(10.0+shiftX,211.0),30.0,vec4(1.0),LEFT,"Value {caption}")
 line(vec2(10.0,230.0),vec2(209.0,230.0),5.0,vec4(0.0,1.0,0.0,1.0))
}
material Screen display {
 surface(f){return Surface{normal:f.normal,albedo:sample2d(Signal,f.uv).xyz}}
}
world {place s.Panel with Screen at translate(vec3(0.0))}
on view(_d){camera{eye:vec3(0.0,0.0,0.5),look:vec3(0.0),fov:90deg}}`;
  const p=await open('changing',webPage(compile(path,{readFile:overlay({[path]:source})})));
  const records=await p.ev(`(async()=>{
    const result=[];
    for(const changes of [{},{shift:72},{caption:138},{opaque:false},{opaque:true,shift:0,caption:2}]){
      wl.io.write(changes);
      const rgba=await wl.pixels(),pixel=(x,y)=>[...rgba.slice(4*(y*320+x),4*(y*320+x)+3)];
      result.push({...wl.textures.stats.Signal,base:pixel(9,10),circle:pixel(92,92),mark:pixel(152,167),line:pixel(44,230),
        label:rgba.slice(4*320*208,4*320*255).reduce((a,v)=>a+v,0)});
    }
    const prev=wl.textures.stats.Signal;
    const ref=await wl.pixels(),bytes=prev.uploadedBytes;
    wl.io.write({shiftX:12});
    const moved=await wl.pixels(),delta=prev.uploadedBytes-bytes;
    let mismatch=0;
    for(let y=235;y<265;y++)for(let x=0;x<270;x++){
      const j=(y*320+x)*4;
      for(let k=0;k<3;k++)mismatch+=ref[j+k]!==moved[j+48+k];
    }
    wl.io.write({shiftX:12.25});
    await wl.pixels();
    const reraster=prev.uploadedBytes-bytes-delta;
    await wl.restart();
    return [result,prev.auxBytes,prev.bytes,delta,mismatch,reraster];
  })()`);
  const [[a,b,c,d,e],aux,main,delta,mismatch,reraster]=records;
  assert.equal(delta,4,'integer translation writes only the destination x');
  assert.equal(mismatch,0,'translation preserves the original glyphs');
  assert.ok(reraster>1024,'subpixel movement invalidates the text sheet');
  assert.equal(aux,0);assert.equal(main,0);
  for(const r of [a,b,c,d,e]){
    assert.deepEqual(r.circle,[255,0,0]);assert.deepEqual(r.base,[0,0,255]);assert.deepEqual(r.line,[0,255,0]);
  }
  assert.deepEqual(a.mark,[255,255,255]);assert.deepEqual(b.mark,b.base);
  assert.ok(b.uploadedBytes-a.uploadedBytes<1024&&c.uploadedBytes-b.uploadedBytes>1024);
  assert.notEqual(b.label,c.label);assert.equal(e.label,a.label);
  assert.deepEqual([a,b,c,d,e].map(r=>r.devicePaints),[1,2,3,3,4]);
  await clean(p);
});

test('projected density follows the largest visible use and avoids reallocation near the boundary',async t=>{
  const {open}=await lab(t);
  const path=join(ROOT,'mem/density.wl');
  const source=`use s from "std/stock"
input width:f32=0.25
texture Dial[128,128] mipmap {
 rect(vec2(0.0),vec2(128.0),vec4(0.1,0.5,0.1,1.0),0.0)
 text(vec2(14.0,55.0),12.0,vec4(1.0),LEFT,"A  1024")
}
texture Pixel[32,32] nearest {circle(vec2(16.0),11.0,vec4(1.0))}
material Panel display {
 surface(f){return Surface{albedo:sample2d(Dial,f.uv).xyz+sample2d(Pixel,f.uv).xyz*0.02,normal:f.normal}}
}
world {place s.Panel with Panel at Transform{pos:vec3(-0.4,0.0,0.0),scale:vec3(0.08)}}
on view(_a){
 draw s.Panel with Panel at Transform{scale:vec3(width)}
 camera{eye:vec3(0.0,0.0,0.5),look:vec3(0.0),fov:90deg}
}`;
  const p=await open('density',webPage(compile(path,{readFile:overlay({[path]:source})})));
  const [snapshots,paints,buffers]=await p.ev(`(async()=>{
    let allocated=0;
    const make=GPUDevice.prototype.createBuffer;
    GPUDevice.prototype.createBuffer=function(d){
      if(d.usage&GPUBufferUsage.VERTEX)allocated++;
      return make.call(this,d);
    };
    const frames=[],paints=[],core=wl.prog.X;
    wl.prog.X={...core};
    for(const {id,name} of wl.prog.meta.textures){
      const key='paint_'+id;
      wl.prog.X[key]=()=>{paints.push(name);return core[key]();};
    }
    for(const width of [.25,.46,.43,.448,.9,.25]){
      wl.io.write({width});
      const rgba=await wl.pixels(),{Dial:d,Pixel:x}=wl.textures.stats;
      frames.push([d.scale,d.uploads,x.scale,x.uploads,d.bytes,d.auxBytes,rgba.reduce((a,b)=>a+b,0)]);
    }
    wl.prog.X=core;
    GPUDevice.prototype.createBuffer=make;
    return [frames,paints,allocated];
  })()`);
  assert.equal(buffers,0,'density changes keep the original instance buffer');
  assert.deepEqual(paints,['Dial','Dial','Dial'],'constant paint runs only on allocation');
  assert.deepEqual(snapshots.map(r=>r.slice(0,4)),[[1,1,1,1],[2,2,1,1],[2,2,1,1],[2,2,1,1],[3,3,1,1],[1,4,1,1]]);
  assert.deepEqual(snapshots[0].slice(4),snapshots.at(-1).slice(4));
  assert.ok(snapshots[4][4]>snapshots[1][4]);
  await clean(p);
});

test('a hidden magnified canvas yields its budget to the next visible one, in either order',async t=>{
  const {open}=await lab(t);
  const path=join(ROOT,'mem/pressure.wl');
  const source=`use s from "std/stock"
input side:i32=1
texture East[1024,960] {rect(vec2(0.0),vec2(1024.0,960.0),vec4(1.0,0.0,0.0,1.0),0.0)}
texture West[1024,960] {rect(vec2(0.0),vec2(1024.0,960.0),vec4(0.0,1.0,0.0,1.0),0.0)}
material A display {surface(f){return Surface{albedo:sample2d(East,f.uv).xyz,normal:f.normal}}}
material B display {surface(f){return Surface{albedo:sample2d(West,f.uv).xyz,normal:f.normal}}}
on view(_a){
 if side==1 {draw s.Panel with A at Transform{scale:vec3(8.5)}}
 if side==2 {draw s.Panel with B at Transform{scale:vec3(8.5)}}
 camera{eye:vec3(0.0,0.0,0.5),look:vec3(0.0),fov:90deg}
}`;
  const p=await open('pressure',webPage(compile(path,{readFile:overlay({[path]:source})})));
  const rows=await p.ev(`(async()=>{
    const records=[];
    for(const side of [1,0,1,2,1]){
      wl.io.write({side});
      const pixels=await wl.pixels(),{East:a,West:b}=wl.textures.stats;
      records.push([a.scale,b.scale,a.uploads,b.uploads,...pixels.slice(4*(160*320+160),4*(160*320+160)+3)]);
    }
    return records;
  })()`);
  assert.deepEqual(rows.map(r=>r.slice(0,4)),[[3,1,1,0],[3,1,1,0],[3,1,1,0],[1,3,1,1],[3,1,2,1]]);
  for(const i of [0,2,4])assert.deepEqual(rows[i].slice(4),[255,0,0]);
  assert.deepEqual(rows[3].slice(4),[0,255,0]);
  await clean(p);
});

test('dirty RGBA updates merge before display, keep old pixels and never sample stale mips',async t=>{
  const {open}=await lab(t);
  const path=join(ROOT,'mem/delta.wl');
  const source=panel.replace('from "chart.png" nearest','[80,80] mipmap')
    .replace('world {place s.Panel with Screen at translate(vec3(0.0))}','input span:f32=1.0')
    .replace('on view(_a){','on view(_a){draw s.Panel with Screen at Transform{scale:vec3(span)}');
  const p=await open('delta',webPage(compile(path,{readFile:overlay({[path]:source})})));
  const rows=await p.ev(`(async()=>{
    const t=wl.textures,raw=new Uint8Array(80*80*4),out=[];
    const box=(x,y,width,height)=>({x,y,width,height});
    const a=box(4,9,10,8),b=box(36,23,15,16);
    function paint(rect,r,g,b){
      for(let y=rect.y;y<rect.y+rect.height;y++)for(let x=rect.x;x<rect.x+rect.width;x++)
        raw.set([r,g,b,255],4*(80*y+x));
    }
    async function read(){
      const pixels=await wl.pixels(),m=t.stats.Chart;
      const at=(x,y)=>[...pixels.slice(4*(320*y+x),4*(320*y+x)+3)];
      out.push([m.uploads,m.uploadedBytes,at(36,50),at(164,127),at(275,237)]);
      return pixels;
    }
    paint(box(0,0,80,80),0,0,255);t.update('Chart',raw,a);await read();
    paint(a,255,0,0);t.update('Chart',raw,a);
    paint(b,0,255,0);t.update('Chart',raw,b);await read();
    let rejected=0;
    for(const bad of [box(79,1,2,1),box(5,-1,2,2),box(.5,1,1,1),box(4,4,0,1)])
      try{t.update('Chart',raw,bad)}catch(e){if(e instanceof RangeError)rejected++}
    wl.io.write({span:.06});
    paint(a,255,255,0);t.update('Chart',raw,a);const sparse=await read();
    t.update('Chart',raw);const full=await read();
    return [out,rejected,sparse.every((c,i)=>c===full[i])];
  })()`);
  const [[initial,merged,sparse],rejected,match]=rows;
  assert.deepEqual(initial,[1,25600,[0,0,255],[0,0,255],[0,0,255]]);
  assert.deepEqual(merged,[2,25600+47*30*4,[255,0,0],[0,255,0],[0,0,255]]);
  assert.equal(sparse[1]-merged[1],10*8*4);
  assert.equal(rejected,4);
  assert.equal(match,true);
  await clean(p);
});

test('rounded surfaces keep straight corners and upload only changing glyph runs',async t=>{
  const {open}=await lab(t);
  const path=join(ROOT,'mem/rounded.wl');
  const code=`use s from "std/stock"
input value:i32=123
input shift:f32=0.0
input overlap:bool=false
texture Board[320,320] nearest {
 rect(vec2(0.0),vec2(320.0),vec4(0.0,0.0,1.0,1.0),32.0)
 text(vec2(45.0,60.0),26.0,vec4(1.0),LEFT,"REFERENCE")
 text(vec2(45.0+shift,148.0),19.0,vec4(1.0),LEFT,"{value}")
 text(vec2(45.0,245.0),29.0,vec4(1.0),LEFT,"Station")
 if overlap {line(vec2(1.0,1.0),vec2(65.0,65.0),10.0,vec4(1.0,0.0,0.0,1.0))}
}
material Face display {
 surface(f){let p=sample2d(Board,f.uv);return Surface{normal:f.normal,albedo:vec3(p.x,p.w,p.z)}}
}
world {place s.Panel with Face at translate(vec3(0.0))}
on view(_a){camera{eye:vec3(0.0,0.0,0.5),look:vec3(0.0),fov:90deg}}`;
  const p=await open('rounded',webPage(compile(path,{readFile:overlay({[path]:code})})));
  const r=await p.ev(`(async()=>{
    const metrics=wl.textures.stats.Board;
    const a=await wl.pixels(),first=metrics.uploadedBytes;
    const pixel=(im,x,y)=>Array.from(im.slice((320*y+x)*4,(320*y+x)*4+3));
    const copies=[],copy=GPUQueue.prototype.copyExternalImageToTexture;
    GPUQueue.prototype.copyExternalImageToTexture=function(src,dst,size){
      copies.push([src.origin,dst.origin,size]);
      return copy.call(this,src,dst,size);
    };
    const images=[],draws=[];
    try{
      for(const input of [{value:124},{value:123},{value:123456789},{value:123},{overlap:true},{overlap:false}]){
        wl.io.write(input);
        images.push(await wl.pixels());
        draws.push(metrics.devicePaints);
      }
    }finally{GPUQueue.prototype.copyExternalImageToTexture=copy;}
    const equal=(x,y)=>x.every((v,i)=>v===y[i]);
    return {first,draws,copy:copies[0],blank:pixel(a,2,2),flat:pixel(a,150,25),line:pixel(images[4],2,2),
      changed:!equal(images[0],a),restored:[1,3,5].every(i=>equal(images[i],a))};
  })()`);
  assert.deepEqual(r.blank,[0,0,0]);
  assert.deepEqual(r.flat,[0,255,255]);
  assert.deepEqual(r.line,[255,255,0]);
  assert.deepEqual(r.draws,[2,3,4,5,5,6]);
  assert.ok(r.changed&&r.restored);
  const [src,dst,[w,h]]=r.copy;
  assert.deepEqual(src,dst);
  assert.ok(src[0]>0&&4*w*h<r.first/2);
  await clean(p);
});

test('GPU query span follows actual work through paint, mip, geometry and single-pass frames',async t=>{
  const {open}=await lab(t);
  const path=join(ROOT,'mem/timing.wl');
  const source=`texture Ink[48,32] mipmap {
 rect(vec2(0.0),vec2(48.0,32.0),vec4(1.0),0.0)
 circle(vec2(24.0,16.0),12.0,vec4(0.2,0.3,0.1,1.0))
}
patch Fabric(u,v){return vec3(u-0.5,v-0.5,0.02*sin(u*6.0))}
material Print display {surface(f){return Surface{albedo:sample2d(Ink,f.uv).xyz,normal:f.normal}}}
world {place Fabric with Print at translate(vec3(0.0))}
on view(_a){camera{eye:vec3(0.0,0.0,0.75),look:vec3(0.0),fov:90deg}}`;
  const p=await open('timing',webPage(compile(path,{readFile:overlay({[path]:source})})));
  const {frames,timed}=await p.ev(`(async()=>{
    await wl.restart();
    const timed=wl.renderer.device.features.has('timestamp-query');
    const proto=GPUCommandEncoder.prototype,frames=[],undo=[];
    for(const kind of ['beginRenderPass','beginComputePass']){
      const original=proto[kind];
      proto[kind]=function(d){
        const w=d.timestampWrites;
        frames.at(-1).push([kind,w?.beginningOfPassWriteIndex??null,w?.endOfPassWriteIndex??null]);
        return original.call(this,d);
      };
      undo.push(()=>proto[kind]=original);
    }
    try{
      for(const lod of [1,0,0]){
        frames.push([]);
        wl.opts({lod});await wl.pixels();
      }
    }finally{for(const restore of undo)restore()}
    return {frames,timed};
  })()`);
  assert.ok(frames[0].length>4);
  assert.equal(frames[0][0][0],'beginRenderPass');
  assert.equal(frames[1][0][0],'beginComputePass');
  assert.equal(frames[2].length,1);
  for(const passes of frames)for(const [i,[,start,end]] of passes.entries()){
    assert.equal(start,timed&&i===0?0:null);
    assert.equal(end,timed&&i===passes.length-1?1:null);
  }
  await clean(p);
});

test('dynamic paint filters sRGB in linear light and keeps straight alpha down to one pixel',async t=>{
  const {open}=await lab(t);
  const path=join(ROOT,'mem/stripe.wl');
  // Alternating one-pixel red and green bars average to 188 per channel
  // in sRGB. Both dimensions are odd after the first reduction.
  const source=panel.replace('texture Chart from "chart.png" nearest',`input opacity:f32=1.0
texture Chart[514,258] mipmap {
  if opacity==1.0 {rect(vec2(0.0),vec2(514.0,258.0),vec4(1.0),0.0)}
  for i in 0..514 {
    rect(vec2(f32(i),0.0),vec2(1.0,258.0),vec4(f32(i%2),1.0-f32(i%2),0.5,opacity),0.0)
  }
}`).replace('0.0,0.0,0.5','0.0,0.0,3.0');
  const p=await open('stripe',webPage(compile(path,{readFile:overlay({[path]:source})})));
  const [samples,groups]=await p.ev(`(async()=>{
    const create=GPUDevice.prototype.createTexture;
    let tex;
    GPUDevice.prototype.createTexture=function(d){
      if(d.size[0]!==514)return create.call(this,d);
      return tex=create.call(this,{...d,usage:d.usage|GPUTextureUsage.COPY_SRC});
    };
    try{await wl.restart();wl.frame(0);}
    finally{GPUDevice.prototype.createTexture=create;}
    const dev=wl.renderer.device,size=tex.mipLevelCount*256;
    const dest=dev.createBuffer({size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
    const frames=[],groups=new Set();
    const dispatch=GPUComputePassEncoder.prototype.dispatchWorkgroups;
    GPUComputePassEncoder.prototype.dispatchWorkgroups=function(...args){
      groups.add(this);
      return dispatch.apply(this,args);
    };
    try{
      for(const opacity of [1,0.5,1]){
        wl.io.write({opacity});wl.step(1);wl.frame(0);
        const encoder=dev.createCommandEncoder();
        for(let m=1;m<tex.mipLevelCount;m++){
          const w=Math.max(1,tex.width>>m),x=w>>1;
          encoder.copyTextureToBuffer({texture:tex,mipLevel:m,origin:[x,0]},
            {buffer:dest,offset:m*256},[1,1]);
        }
        dev.queue.submit([encoder.finish()]);
        await dest.mapAsync(GPUMapMode.READ);
        const bytes=new Uint8Array(dest.getMappedRange());
        frames.push(Array.from({length:tex.mipLevelCount-1},(_,i)=>[...bytes.subarray(256*(i+1),256*(i+1)+4)]));
        dest.unmap();
      }
    }finally{
      GPUComputePassEncoder.prototype.dispatchWorkgroups=dispatch;
      dest.destroy();
    }
    return [frames,groups.size];
  })()`);
  assert.equal(groups,2); // One compute pass per changed source, including all nine levels.
  assert.deepEqual(samples.map(s=>s.length),[9,9,9]);
  assert.deepEqual(samples[0],samples[2]);
  for(const [i,row] of samples.entries())for(const [r,g,b,a] of row){
    assert.ok(Math.abs(r-188)<=1&&Math.abs(g-188)<=1&&Math.abs(b-128)<=1,[r,g,b,a].join());
    assert.ok(Math.abs(a-(i===1?128:255))<=1);
  }
  await clean(p);
});

test('dirty mip regions match full regeneration at every level of an odd-sized texture',async t=>{
  const {open}=await lab(t);
  const path=join(ROOT,'mem/mip-edges.wl');
  const source=panel.replace('from "chart.png" nearest','[2243,1923] mipmap');
  const p=await open('mip-edges',webPage(compile(path,{readFile:overlay({[path]:source})})));
  const results=await p.ev(`(async()=>{
    let tex;
    const create=GPUDevice.prototype.createTexture;
    GPUDevice.prototype.createTexture=function(d){
      if(d.size[0]!==2243)return create.call(this,d);
      return tex=create.call(this,{...d,usage:d.usage|GPUTextureUsage.COPY_SRC});
    };
    const w=2243,h=1923,rgba=new Uint8Array(w*h*4);
    try{
      await wl.restart();wl.frame(0);
      if(tex)throw Error('Allocated full external texture before its first frame');
      wl.textures.update('Chart',rgba);wl.frame(0);
      if(tex?.width!==w||tex?.height!==h)throw Error('Missing external texture');
    }finally{GPUDevice.prototype.createTexture=create}
    const dev=wl.renderer.device;
    const levels=[];
    let size=0;
    for(let i=1;i<tex.mipLevelCount;i++){
      const width=Math.max(w>>i,1),height=Math.max(h>>i,1),stride=Math.ceil(width/64)*256;
      levels.push([i,size,stride,width,height]);size+=height*stride;
    }
    const dest=dev.createBuffer({size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
    async function capture(dirty,input=rgba){
      wl.textures.update('Chart',input,dirty);
      if(input!==rgba)input.fill(0);
      wl.frame(0);
      const e=dev.createCommandEncoder();
      for(const [mipLevel,offset,bytesPerRow,x,y] of levels)
        e.copyTextureToBuffer({texture:tex,mipLevel},{buffer:dest,offset,bytesPerRow},[x,y]);
      dev.queue.submit([e.finish()]);
      await dest.mapAsync(GPUMapMode.READ);
      const bytes=new Uint8Array(dest.getMappedRange()).slice();
      dest.unmap();
      return bytes;
    }
    for(let j=0;j<rgba.length;j++)rgba[j]=(j*37+(j>>13))&255;
    await capture();
    const clips=[],out=[],rect=GPURenderPassEncoder.prototype.setScissorRect;
    const write=GPUQueue.prototype.writeTexture;
    let layout,copies=0,bytes=0;
    GPUQueue.prototype.writeTexture=function(dst,data,opts,size){
      if(dst.texture===tex){
        layout=[data.byteLength,opts.offset,opts.bytesPerRow];
        copies++;bytes+=4*size[0]*size[1];
      }
      return write.call(this,dst,data,opts,size);
    };
    GPURenderPassEncoder.prototype.setScissorRect=function(...a){clips.push(a);return rect.apply(this,a)};
    try{
      for(const [x,y,width,height] of [[0,0,1,1],[2010,1833,233,90],[811,307,232,199],[1121,961,1,1]]){
        clips.length=0;
        for(let k=y;k<y+height;k++)rgba.fill(213,4*(w*k+x),4*(w*k+x+width));
        const patch=await capture({x,y,width,height}),n=clips.length;
        if(height>1&&(layout[0]!==4*width*height||layout[1]!==0||layout[2]!==4*width))
          throw Error('Sparse source still spans unchanged columns');
        const full=await capture();
        out.push([n,clips.length-n,patch.findIndex((v,i)=>v!==full[i])]);
      }
      // Reuse the caller's storage immediately. Exercise both a packed
      // band and a narrow, unaligned source view at a nonzero origin.
      const view=new Uint8ClampedArray(new ArrayBuffer(rgba.length+1),1);
      for(const [x,y,width,height] of [[0,11,w,3],[77,16,2,127]]){
        for(let k=y;k<y+height;k++)rgba.fill(138,4*(w*k+x),4*(w*k+x+width));
        view.set(rgba);
        const partial=await capture({x,y,width,height},view);
        const full=await capture();
        if(partial.some((v,i)=>v!==full[i]))throw Error('RGBA view mismatch at '+x+','+y);
      }
      // Separated edits (more than the copy limit) must fit a bounded
      // set of uploads and retain all earlier data, including overlap.
      const edits=[[4,7],[2150,1866],[0,1870],[2180,0],[1035,20],[4,7]];
      const stats=wl.textures.stats.Chart,before=stats.uploadedBytes;
      copies=bytes=0;
      const input=new Uint8Array(rgba);
      for(const [i,[x,y]] of edits.entries()){
        for(let k=y;k<y+23;k++)rgba.fill(5+i*17,4*(w*k+x),4*(w*k+x+27));
        if(i+1===edits.length)break;
        input.set(rgba);
        wl.textures.update('Chart',input,{x,y,width:27,height:23});
        input.fill(0);
      }
      const patch=await capture({x:4,y:7,width:27,height:23});
      const counts=[copies,bytes,stats.uploadedBytes-before];
      const full=await capture();
      out.push([...counts,patch.findIndex((v,i)=>v!==full[i])]);
    }finally{
      GPUQueue.prototype.writeTexture=write;
      GPURenderPassEncoder.prototype.setScissorRect=rect;
      dest.destroy();
    }
    return out;
  })()`,30000);
  const [calls,bytes,reported,mismatch]=results.pop();
  assert.deepEqual(results,Array.from({length:4},()=>[2,0,-1]));
  assert.ok(calls>1&&calls<=4);
  assert.ok(bytes<2243*1923*4/8);
  assert.equal(reported,bytes);
  assert.equal(mismatch,-1);
  await clean(p);
});

test('canvas and bitmap damage uses matching source and destination origins across hidden frames',async t=>{
  const {open}=await lab(t);
  const path=join(ROOT,'mem/dirty-canvas.wl');
  const source=panel.replace('from "chart.png" nearest','[97,59] mipmap')
    .replace('world {place s.Panel with Screen at translate(vec3(0.0))}','input show:bool=true')
    .replace('on view(_a){','on view(_a){if show {draw s.Panel with Screen at translate(vec3(0.0))}');
  const p=await open('canvas-damage',webPage(compile(path,{readFile:overlay({[path]:source})})));
  const records=await p.ev(`(async()=>{
    const t=wl.textures,m=t.stats.Chart,out=[];
    const a={x:1,y:2,width:11,height:9},b={x:75,y:39,width:22,height:20};
    const c=document.createElement('canvas');c.width=97;c.height=59;
    const layer=new OffscreenCanvas(97,59);
    for(const surface of [c,layer,'bitmap']){
      const bitmap=surface==='bitmap';
      const canvas=bitmap?layer:surface,ctx=canvas.getContext('2d');
      async function send(dirty){
        const frame=bitmap?await createImageBitmap(canvas):canvas;
        t.update('Chart',frame,dirty);
        const data=await wl.pixels();
        if(bitmap)frame.close();
        return data;
      }
      ctx.fillStyle='#27394a';ctx.fillRect(0,0,97,59);
      let n=m.uploadedBytes;
      await send(a);
      const first=m.uploadedBytes-n;
      n=m.uploadedBytes;
      wl.io.write({show:false});
      ctx.fillStyle='#c72e31';ctx.fillRect(a.x,a.y,a.width,a.height);
      await send(a);
      const hidden=m.uploadedBytes-n;
      ctx.clearRect(b.x,b.y,b.width,b.height);
      ctx.fillStyle='rgba(17,229,197,.8)';ctx.fillRect(b.x,b.y,b.width,b.height);
      wl.io.write({show:true});
      const merged=await send(b),both=m.uploadedBytes-n;
      const full=await send();
      n=m.uploadedBytes;
      ctx.fillStyle='#e1aa00';ctx.fillRect(b.x,b.y,b.width,b.height);
      const edge=await send(b),part=m.uploadedBytes-n;
      const all=await send();
      t.clear('Chart');await wl.pixels();
      n=m.uploadedBytes;
      const reset=await send(a);
      out.push([first,hidden,both,part,m.uploadedBytes-n,
        merged.every((v,i)=>v===full[i]),edge.every((v,i)=>v===all[i]&&v===reset[i]),
        edge.some((v,i)=>v!==merged[i])]);
    }
    return out;
  })()`,30000);
  const bytes=97*59*4;
  assert.deepEqual(records,Array.from({length:3},()=>[bytes,0,96*57*4,22*20*4,bytes,true,true,true]));
  await clean(p);
});

test('subpixel chart marks integrate the pixel footprint at centres and edges',async t=>{
  const {open}=await lab(t);
  const path=join(ROOT,'mem/hairline.wl');
  const code=`use s from "std/stock"
input phase:f32=0.0
texture Card[256,256] nearest {
 rect(vec2(0.0),vec2(256.0),vec4(0.0,0.0,0.0,1.0),0.0)
 rect(vec2(8.375,8.25),vec2(0.25,0.5),vec4(1.0),0.0)
 line(vec2(20.0,41.5+phase),vec2(220.0,41.5+phase),0.25,vec4(1.0))
 line(vec2(20.0,48.0),vec2(220.0,48.0),0.25,vec4(1.0))
 line(vec2(100.0),vec2(200.0),0.25,vec4(1.0))
 circle(vec2(18.5,65.5),0.125,vec4(1.0))
 rect(vec2(30.125,65.25),vec2(0.75,0.5),vec4(1.0),0.25)
 line(vec2(50.4375,72.5),vec2(50.5625,72.5),0.25,vec4(1.0))
 radial(vec2(180.5,75.5),20.0,vec4(1.0),vec4(0.0,0.0,0.0,1.0))
}
material Sign display {surface(f){return Surface{albedo:sample2d(Card,f.uv).xyz,normal:f.normal}}}
world {place s.Panel with Sign at translate(vec3(0.0))}
on view(_a){camera{eye:vec3(0.0,0.0,0.5),look:vec3(0.0),fov:90deg}}`;
  const p=await open('hairline',webPage(compile(path,{readFile:overlay({[path]:code})})),256,256);
  const px=await p.pixels();
  assert.ok(await p.ev('wl.textures.stats.Card.devicePaints>0'));
  const check=(x,y,a)=>{
    const value=px[4*(x+y*256)];
    assert.ok(Math.abs(value-255*a)<2,`(${x},${y}): ${value} vs ${255*a}`);
  };
  check(8,8,.125);
  check(120,41,.25);
  check(19,41,Math.PI*.125**2/2);
  check(18,65,Math.PI*.125**2);
  check(30,65,.75*.5-(4-Math.PI)*.25**2);
  check(50,72,.125*.25+Math.PI*.125**2);
  check(180,75,1);check(185,75,.75);
  check(120,47,.125);check(120,48,.125);
  // Unit square minus two right triangles cut by the diagonal.
  const d=.25/Math.SQRT2;
  check(146,146,1-(1-d)**2);
  check(147,146,d*d/2);
  // A translating hairline must not pulse as its centre crosses a pixel.
  const totals=await p.ev(`(async()=>{
    const totals=[];
    for(let i=0;i<=16;i++){
      wl.io.write({phase:i/16});
      const p=await wl.pixels();
      totals.push([40,41,42,43].reduce((a,y)=>a+p[4*(y*256+120)],0));
    }
    return totals;
  })()`);
  for(const total of totals)assert.ok(Math.abs(total-255*.25)<2,JSON.stringify(totals));
  await clean(p);
});

test('PBR import keeps data linear and transforms normal maps under UV rotation and reflection',async t=>{
  const {open}=await lab(t);
  // Constant channel fixtures avoid colour differences due to filtering.
  const pixel=(...v)=>pngFixture(1,1,v.length,8,[0,...v]);
  const code=`use s from "std/stock"
    texture A from "opaque.png" normal_gl "gl.png" orm "orm.png"
    texture B from "alpha.png" normal_dx "dx.png" orm "orm.png"
    uniform mode:i32=0
    material View display {surface(f){
      var uv=f.uv
      if mode==1 {uv=f.uv.yx}
      if mode==2 {uv=vec2(-f.uv.x,f.uv.y)}
      if mode==3 {uv=vec2(0.0)}
      let a=sample_pbr(A,f,uv,1.0)
      let b=sample_pbr(B,f,uv,1.0)
      var color=vec3(0.5)+0.5*a.normal
      if mode==4 {color=vec3(0.5)+0.5*b.normal}
      if mode==5 {color=vec3(a.ao,a.rough,a.metal)}
      if mode==6 {color=vec3(b.ao,b.rough,b.metal)}
      if mode==7 {color=vec3(b.opacity,a.opacity,0.0)}
      if mode==8 {color=a.albedo}
      if mode==9 {color=vec3(0.5)+0.5*tangent_normal(f,uv,vec2(192.0,64.0)/255.0,1.0)}
      return Surface{normal:f.normal,albedo:color}
    }}
    world{place s.Panel with View at translate(vec3(0.0))}
    on view(a){mode=i32(round(a*16.0));camera{eye:vec3(0.0,0.0,0.5),look:vec3(0.0),fov:90deg}}`;
  const maps={'opaque.png':pixel(115,41,170),'alpha.png':pixel(115,41,170,128),'gl.png':pixel(192,192,217),'dx.png':pixel(192,64,217),'orm.png':pixel(11,153,222)};
  const c=compile(mem,{...src(code),portable:true,readImage:f=>maps[f.split('/').pop()]});
  assert.equal(c.meta.textures.length,5);
  const p=await open('tangent',webPage(c));
  const out=[];
  for(let j=0;j<10;j++)out.push(Array.from((await p.pixels(j/16)).slice(160*320*4+640,160*320*4+643)));
  t.diagnostic(JSON.stringify(out));
  const toCode=value=>Math.round(255*(value<0.0031308?12.92*value:1.055*value**(1/2.4)-0.055));
  const near=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<=2,a+' vs '+b));
  const u=64/127,up=(1+u)*.5,down=1-up,z=.5+.5*Math.sqrt(1-2*u*u);
  near(out[0],[up,up,z].map(toCode));near(out[1],[down,down,z].map(toCode));
  near(out[2],[down,up,z].map(toCode));near(out[3],[188,188,255]);
  near(out[4],out[0]);near(out[9],out[0]);
  near(out[5],[11,153,222].map(x=>toCode(x/255)));near(out[6],out[5]);
  near(out[7],[188,255,0]);near(out[8],[115,41,170]);await clean(p);await p.close();
});

test('shared samplers survive changes of texture page across twenty materials', async t=>{
  const {open}=await lab(t);
  const ids=Array.from({length:20},(_,i)=>i);
  const code=`use s from "std/stock"
    texture Common[1,1] {rect(vec2(0.0),vec2(1.0),vec4(0.0,1.0,0.0,1.0),0.0)}
    fn sharedTone(f:Fragment)->vec3{return sample2d(Common,f.uv).xyz}
    ${ids.map(i=>`texture Swatch${i}[1,1] {rect(vec2(0.0),vec2(1.0),vec4(${i}.0/20.0,0.0,0.0,1.0),0.0)}
    material M${i} display {surface(f){
      return Surface{normal:f.normal,albedo:sample2d(Swatch${i},f.uv).xyz+sharedTone(f)*0.5}
    }}`).join('\n')}
    world{${ids.map(i=>`place s.Panel with M${i} at transform(vec3(-0.95+${i}.0*0.1,0.0,0.0),NO_ROTATION,vec3(0.1,1.0,1.0))`).join('\n')}}
    on view(a){camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0),fov:90deg}}`;
  const c=compile(mem,{...src(code),portable:true});
  assert.equal(c.meta.texturePages.length,2);assert.ok(c.meta.texturePages.every(a=>a.length<=16));
  assert.equal(c.meta.requiredLimits,undefined);
  const p=await open('pages',webPage(c)),frame=await p.pixels(0);
  const rgb=ids.map(i=>Array.from(frame.slice(4*(160*320+16*i+8),4*(160*320+16*i+8)+3)));
  t.diagnostic(JSON.stringify(rgb));
  for(const [i,[r,g,b]] of rgb.entries()){
    if(i)assert.ok(r>rgb[i-1][0]);
    assert.ok(Math.abs(g-188)<3 && b===0);
  }
  await clean(p);await p.close();
});

test('a mirror sees the same material pages as the camera, including off-screen textures',async t=>{
  const {open}=await lab(t);
  const ids=Array.from({length:15},(_,i)=>i);
  const code=`use s from "std/stock"
    material Silver {surface(f){
      return Surface{normal:f.normal,albedo:vec3(0.0),metal:1.0,mirror:1.0,rough:0.0}
    }}
    ${ids.map(i=>`texture Tile${i}[1,1] {rect(vec2(0.0),vec2(1.0),vec4(${i<10?'1.0,0.0':'0.0,1.0'},0.0,1.0),0.0)}
    material Card${i} two_sided {surface(f){
      return Surface{albedo:vec3(0.0),normal:f.normal,unlit:true,glow:sample2d(Tile${i},f.uv).xyz}
    }}`).join('\n')}
    world{
      place s.Panel with Silver at transform(vec3(0.0),NO_ROTATION,vec3(2.0))
      ${ids.map(i=>`place s.Panel with Card${i} at transform(vec3(-2.8+${i}.0*0.4,0.0,2.0),NO_ROTATION,vec3(0.4,1.0,1.0))`).join('\n')}
    }
    on view(a){
      camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0),fov:90deg}
      reflection{height:0.0,normal:vec3(0.0,0.0,1.0)}
      grade{bloom:0.0,vignette:0.0}
    }`;
  const c=compile(mem,{...src(code),portable:true});
  assert.equal(c.meta.texturePages.length,2);
  const p=await open('mirror-pages',webPage(c)),frame=await p.pixels(0);
  for(const i of ids){
    const index=4*(160*320+Math.floor((i+.5)*320/ids.length));
    const delta=frame[index]-frame[index+1];
    assert.ok((i<10?delta:-delta)>70,'reflected card '+i+' red-green '+delta);
  }
  await clean(p);await p.close();
});

test('wide static maps negotiate device dimensions, preserve split sizes and accept linear base colour',()=>{
  const code=`use s from "std/stock"
    texture A from "base.png" normal_dx "n.png" orm "m.png" linear nearest
    material M {surface(f){return sample_pbr(A,f,f.uv,1.0)}}
    world{place s.Panel with M at translate(vec3(0.0))}
    on view(a){camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}}`;
  const maps={'base.png':pngFixture(1,1,1,16,[0,0x82,0x82]),
    'n.png':pngFixture(8193,1,3,8,Buffer.alloc(8193*3+1)),
    'm.png':pngFixture(1,1,3,8,[0,255,115,0])};
  const c=compile(mem,{...src(code),portable:true,readImage:f=>maps[f.split('/').pop()]});
  assert.equal(c.meta.requiredLimits.maxTextureDimension2D,8193);
  assert.deepEqual(c.meta.textures.map(t=>t.width),[1,8193,1]);
  assert.ok(c.meta.textures.every(t=>t.space==='linear'&&t.filter==='nearest'));
  assert.ok(c.diags.json().some(d=>d.code==='W0306'));
});

test('both published material recipes compile and draw without host extensions',async t=>{
  const {open}=await lab(t);
  const [info]=catalog('pbr');
  const recipes=[...readFileSync(join(ROOT,info.example),'utf8').matchAll(/```text\n([\s\S]+?)\n```/g)].map(m=>m[1]);
  assert.ok(recipes[0].includes(info.use));
  const manual=recipes[0].replace(/texture Grain[\s\S]+?(?=world \{)/,recipes[1]+'\n').replace('with Finish','with Weather');
  for(const [i,code] of [recipes[0],manual].entries()){
    const c=compile(mem,{...src(code),portable:true,readImage:()=>chart(3)});
    assert.equal(c.meta.samplers.length,1);
    const p=await open('recipe'+i,webPage(c));
    const frame=await p.pixels(0);
    assert.ok(frame[(160*320+160)*4+3]>0);
    await clean(p);await p.close();
  }
});

test('a minified packed PBR set preserves slope variance, linear masks and its offline restart',async t=>{
  const {open}=await lab(t);
  const side=128;
  function image(sample){
    const row=[0];
    for(let x=0;x<side;x++)row.push(...sample(x));
    return pngFixture(side,side,3,8,Array(side).fill(row).flat());
  }
  const images={
    'base.png':image(()=>[75,127,191]),
    'ridge.png':image(x=>[128+(x%2?32:-32),128,255]),
    'flat.png':image(()=>[128,128,255]),
    'orm.png':image(()=>[85,51,170])
  };
  const code=`use s from "std/stock"
    texture A from "base.png" normal_dx "ridge.png" orm "orm.png"
    texture B from "base.png" normal_dx "flat.png" orm "orm.png"
    material M display {surface(f){
      let uv=f.uv*512.0
      let a=sample_pbr(A,f,uv,1.0)
      let b=sample_pbr(B,f,uv,1.0)
      return Surface{normal:f.normal,albedo:vec3(a.rough,b.rough,a.metal-a.ao)}
    }}
    world{place s.Panel with M at translate(vec3(0.0))}
    on view(a){camera{eye:vec3(0.0,0.0,0.5),look:vec3(0.0),fov:90deg}}`;
  const c=compile(mem,{...src(code),portable:true,readImage:f=>images[f.split('/').pop()]});
  assert.equal(c.meta.textures.filter(t=>t.moments).length,2);
  const original=new WebAssembly.Module(c.wasm);
  for(const {id} of c.meta.textures)
    assert.equal(WebAssembly.Module.customSections(original,'world.image'+id)[0].byteLength,4*side*side);
  const p=await open('slopes',webPage(c));
  const srgb=v=>Math.round(255*(1.055*v**(1/2.4)-.055));
  const expected=[(0.2**4+0.5*(32/127)**2)**.25,0.2,1/3].map(srgb);
  for(let i=0;i<2;i++){
    if(i)await p.ev('wl.restart()');
    const start=4*(160*320+160);
    const rgb=Array.from((await p.pixels(0)).slice(start,start+3));
    t.diagnostic(JSON.stringify({expected,rgb}));
    assert.ok(rgb.every((v,k)=>Math.abs(v-expected[k])<=2));
    await clean(p);
  }
});
