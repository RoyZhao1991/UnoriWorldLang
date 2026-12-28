import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {webPage} from '../src/web.mjs';
import {digest} from './scatter-beam.mjs';
import {png} from '../src/image.mjs';
import {createImprint} from '../runtime/imprint.js';
import {audit,build,file,reading,sweep} from './heat-paths-audit.mjs';

function observe(){
  const q=s=>document.querySelector(s),s=wl.io.state(),ink=wl.io.imprint('digits');
  const run=q('[data-run=core]'),screen=q('.screen');
  const mark=key=>q('[data-id=levels] [data-key='+key+'] [data-mark=mark]');
  const rect=el=>{const b=el.getBoundingClientRect();return [b.left/innerWidth,b.top/innerHeight,b.width/innerWidth,b.height/innerHeight];};
  return {width:innerWidth,height:innerHeight,aspect:s.values.aspect,power:s.values.power,cooling:s.values.cooling,
    output:s.outputs,ink,issue:s.issue,selected:s.selected,pressed:run.getAttribute('aria-pressed'),
    sliders:[+q('#field-source').value,+q('#field-flow').value],run:run.textContent,caption:q('[data-id=caption]').textContent,
    bars:['chip','plate','fin'].map(k=>+mark(k).dataset.value),chart:wl.io.chart('levels').points.map(p=>+p.values[0]),
    box:rect(run),target:rect(mark('chip')),diagnostics:wl.io.diagnose(),
    occupied:[...document.querySelectorAll('#story .brand,#story .screen > *,#story .nav')].map(rect),
    scroll:[screen.scrollWidth-screen.clientWidth,screen.scrollHeight-screen.clientHeight]};
}

// Read only the manual page. Keep all point clouds in memory, never on disk.
function memory(direct){
  const {meta,f32}=wl.prog,addr=meta.imprints[0].addresses,count=3584;
  const state=wl.io.state(),stats=wl.stats(),ink=wl.io.imprint('digits');
  const points=f32.slice(addr.points/4,addr.points/4+4*count);
  const xyz=new Float32Array(count*3),base=meta.layout.insts.addr/4+16*(stats.dynamic-count);
  const [l,t,w,h]=ink.fit,aspect=state.values.aspect;
  const span=Math.min(w*aspect,h),width=.64*span,height=width*ink.box[3]/(ink.box[2]*aspect);
  let max=0,bad=0;
  for(let i=0;i<count;i++){
    const k=base+16*i,x=f32[k],y=f32[k+1],z=f32[k+2],j=i*4;
    const u=.5+x/(10-.5*z)/aspect,v=.5-y/(10-.5*z);
    xyz[3*i]=u;xyz[3*i+1]=v;xyz[3*i+2]=z;
    const du=l+w/2+(points[j]-.5)*width/aspect,dv=t+h/2-.231*span+(points[j+1]-.5)*height;
    max=Math.max(max,Math.abs(du-u),Math.abs(dv-v));
    if(!(points[j]>=0&&points[j]<=1&&points[j+1]>=0&&points[j+1]<=1&&points[j+2]>0&&points[j+2]<=1&&
        Number.isInteger(points[j+3])&&points[j+3]>=0&&points[j+3]<ink.clusters))bad++;
  }
  const encode=a=>btoa(String.fromCharCode(...new Uint8Array(a.buffer,a.byteOffset,a.byteLength)));
  const sample=direct&&window.heatSample(document.querySelector('[data-run=core]'),count);
  return {time:state.simulation,hash:wl.hash(),step:state.step,generation:state.generation,dynamic:stats.dynamic,
    max,bad,raw:encode(points),xyz:encode(xyz),progress:f32[addr.progress/4],
    direct:sample&&encode(sample.points),directStatus:sample&&sample.status};
}
function setHash(points){
  const data=Buffer.from(points.buffer,points.byteOffset,points.byteLength);
  return digest(Array.from({length:points.length/4},(_,i)=>data.toString('hex',16*i,16*i+16)).sort().join(''));
}
function difference(a,b,stride,scale){
  let max=0;
  for(let i=0;i<a.length;i+=stride)for(let j=0;j<scale.length;j++)
    max=Math.max(max,Math.abs(a[i+j]-b[i+j])*scale[j]);
  return max;
}
async function manual(p,report){
  const m=report.motion={projectionError:0};
  await p.ev(`window.heatSample=(${createImprint})(document.getElementById('stage'));
    window.command=(action,opts={})=>{
      const {generation,revision,branch}=wl.io.state();
      const reply=wl.io.command({id:'heat-'+generation+'-'+revision,source:'user',generation,revision,branch,
        expires:Date.now()+60000,action,...opts});
      if(reply.status!=='applied')throw Error(reply.reason);
    };command('pause');wl.frame(0);true`);
  const step=n=>p.ev('wl.step('+n+');wl.frame(0);true');
  const act=(action,key)=>p.ev('command('+JSON.stringify(action)+','+JSON.stringify({key})+');wl.frame(0);true');
  const set=changes=>{
    const units=Object.fromEntries(Object.keys(changes).map(k=>[k,k==='power'?' W':' W/(m²·K)']));
    return p.ev('command("set",'+JSON.stringify({changes,units})+');wl.step(1);wl.frame(0);true');
  };
  async function read(direct=false){
    const [s,v]=await p.ev('[('+observe+')(),('+memory+')('+direct+')]');
    reading(s);
    assert.equal(v.dynamic,3913);assert.equal(v.bad,0);
    m.projectionError=Math.max(m.projectionError,v.max);
    assert.ok(v.max<2e-6,'source to projected digit displacement '+v.max);
    assert.equal(v.progress,Math.fround(s.ink.progress));
    const decode=b64=>{const a=Buffer.from(b64,'base64');return new Float32Array(a.buffer,a.byteOffset,a.byteLength/4);};
    const raw=decode(v.raw),xyz=decode(v.xyz);
    assert.equal(raw.length,4*3584);assert.equal(xyz.length,3*3584);
    if(direct){
      assert.equal(v.directStatus,1);
      assert.equal(setHash(raw),setHash(decode(v.direct)));
    }
    return {...s,...v,raw,xyz,direct:v.direct&&decode(v.direct)};
  }
  const start=await read(true);
  assert.deepEqual([start.power,start.cooling,start.output.revisions],[180,42,1]);
  m.initialHash=start.hash;m.initialSet=setHash(start.raw);
  await act('save','base');
  await set({power:60});const first=await read();
  assert.equal(first.progress,0);
  await step(8);const control=await read();
  assert.ok(Math.abs(control.progress-8/60/.38)<1e-6);
  await act('restore','base');const restored=await read(true);
  assert.equal(restored.progress,1);assert.ok(restored.generation>start.generation);
  assert.equal(restored.output.revisions,1);
  m.restoredHash=restored.hash;m.restoredSet=setHash(restored.raw);
  await set({power:60});await step(7);
  const before=await read();
  assert.ok(Math.abs(before.progress-7/60/.38)<1e-6);
  await set({cooling:96});const interrupted=await read();
  assert.equal(interrupted.output.revisions,3);
  assert.equal(interrupted.ink.transitions,before.ink.transitions+1);
  Object.assign(m,{controlTime:control.time,interruptTime:interrupted.time,beforeProgress:before.progress,
    restartProgress:interrupted.progress,maxInkJump:difference(control.raw,interrupted.raw,4,[1,1,1]),
    maxPixelJump:difference(control.xyz,interrupted.xyz,3,[control.width,control.height])});
  assert.equal(m.maxInkJump,0);assert.ok(m.maxPixelJump<.01,'interruption '+JSON.stringify(m));
  await step(10);
  const middle=await read();
  assert.ok(Math.abs(middle.progress-10/60/.38)<1e-6);
  assert.notDeepEqual(middle.raw,interrupted.raw);
  await p.ev('wl.frame(0);wl.frame(.5);wl.frame(0);true');
  const repeated=await read();
  assert.equal(middle.step,repeated.step);
  assert.deepEqual(middle.raw,repeated.raw);assert.deepEqual(middle.xyz,repeated.xyz);
  assert.equal(middle.ink.solves,repeated.ink.solves);
  Object.assign(m,{middleProgress:middle.progress,reuseHash:middle.hash,repeatHash:repeated.hash,
    sameTickReads:middle.ink.reads,repeatReads:repeated.ink.reads});
  await step(12);assert.ok((await read()).progress<1);
  await step(1);const done=await read(true);
  assert.equal(done.output.revisions,3);assert.equal(done.ink.reads,interrupted.ink.reads);
  Object.assign(m,{endProgress:done.progress,endSet:setHash(done.raw),directSet:setHash(done.direct)});
  await set({power:240,cooling:42});await step(23);
  const two=await read(true);
  await set({cooling:24});
  const three=await read();
  assert.deepEqual([two.ink.clusters,three.ink.clusters],[2,3]);
  m.digitBoundary={from:two.run,to:three.run,normalized:difference(two.raw,three.raw,4,[1,1,1]),
    pixel:difference(two.xyz,three.xyz,3,[two.width,two.height])};
  assert.equal(m.digitBoundary.normalized,0);
  assert.ok(m.digitBoundary.pixel<.01,'digit count changed '+JSON.stringify(m.digitBoundary));
  await step(23);const wide=await read(true);
  await p.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
  assert.ok(await p.until('Math.abs(wl.io.state().values.aspect-390/844)<1e-6'));
  await step(1);await step(23);
  const portrait=await read(true);
  assert.notDeepEqual(wide.ink.fit,portrait.ink.fit);
  assert.equal(portrait.output.revisions,wide.output.revisions);
  assert.ok(portrait.ink.solves>wide.ink.solves);
  m.resizeSet=setHash(portrait.raw);m.resizeDirect=setHash(portrait.direct);
}

async function released(p,report){
  async function click(selector,part=.5){
    const [x,y]=await p.ev(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});
      const r=el.getBoundingClientRect();return [r.left+r.width*${part},r.top+r.height/2];})()`);
    await p.mouse('mousePressed',x,y,{buttons:1,button:'left',clickCount:1});
    await p.mouse('mouseReleased',x,y,{buttons:0,button:'left',clickCount:1});
  }
  const get=async()=>{const s=await p.ev('('+observe+')()');reading(s);return s;};
  for(const [width,height] of [[1280,720],[390,844]]){
    await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    assert.ok(await p.until(`Math.abs(wl.io.state().values.aspect-${width/height})<1e-6&&
      wl.io.imprint("digits").progress===1&&Math.abs(wl.io.imprint("digits").box[0]-document.querySelector('[data-run=core]').getBoundingClientRect().x/innerWidth)<1e-6`));
    for(const [key,id,value,part] of [['cooling','flow',24,.001],['power','source',240,.999],
        ['cooling','flow',96,.999],['power','source',60,.001]]){
      const prior=await p.ev('wl.io.state().outputs.revisions');
      await click('#field-'+id,part);
      const ok=await p.until(`wl.io.state().values.${key}===${value}&&wl.io.state().outputs.revisions>${prior}&&
        wl.io.imprint('digits').text===String(wl.io.state().outputs.junction)&&wl.io.imprint('digits').progress===1`,12000);
      assert.ok(ok,JSON.stringify(await p.ev('('+observe+')()')));
      const s=await get();
      assert.equal(s.output.revisions,prior+1);
      report.views.push(s);
    }
    const order=[];
    for(const [selector,key] of [['[data-run=core]','chip'],['[data-key=fin] [data-mark=mark]','fin'],[null,'chip']]){
      if(selector)await click(selector);
      else{
        await p.ev('document.querySelector("[data-run=core]").focus()');
        for(const type of ['keyDown','keyUp'])await p.cdp('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      }
      assert.ok(await p.until(`wl.io.state().selected==='${key}'&&wl.io.imprint("digits").selected===${key==='chip'}`));
      const selected=await get();
      assert.equal(selected.output.revisions,report.views.at(-1).output.revisions);
      order.push(selected.selected);
    }
    report.selection.push(order);
    const img=png(await p.shot());
    const [x,y,w,h]=report.views.at(-1).ink.fit;
    let warm=0,cool=0;
    for(let j=Math.ceil(height*y);j<height*(y+h);j++)for(let i=Math.ceil(width*x);i<width*(x+w);i++){
      const k=(j*img.width+i)*4,r=img.rgba[k],g=img.rgba[k+1],b=img.rgba[k+2];
      if(r>155&&r>1.2*b)warm++;
      if(b>105&&b>1.25*r&&g>85)cool++;
    }
    report.visible.push({width,height,warm,cool});
  }
}

test('offline heat network, responsive controls, interrupted ink, exact endpoint and restore',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-heat-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  const report={source:digest(readFileSync(file)),views:[],selection:[],visible:[]};
  for(const release of [false,true]){
    const c=build(release),html=webPage(c),mode=release?'release':'manual';
    report[mode]=digest(html);
    if(release)report.sweep=sweep(c);
    const [binding]=c.meta.imprints;
    for(const [slot,addr] of Object.entries(binding.addresses)){
      const words=slot==='points'?binding.count*4:['box','target','fit'].includes(slot)?4:1;
      assert.ok(addr>=0&&addr+4*words<=Math.min(c.meta.rewind[0],c.meta.stateRange[0]));
    }
    const path=join(dir,mode+'.html');writeFileSync(path,html);
    const p=await b.page('about:blank');
    try{
      await p.cdp('Network.enable');
      await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
      await p.cdp('Page.navigate',{url:pathToFileURL(path).href+'?quality=native'+(release?'':'&manual=1')});
      await p.ready(45000);
      assert.equal(await p.ev('!!wl.prog'),!release);
      await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
      if(release)await released(p,report);else await manual(p,report);
      assert.equal(await p.ev('document.getElementById("trap").hidden'),true);
      assert.deepEqual(p.errors(),[]);
    }finally{await p.close();}
  }
  t.diagnostic(JSON.stringify({motion:report.motion,visible:report.visible}));
  audit(report);
  if(process.env.WL_HEAT_REPORT)writeFileSync(process.env.WL_HEAT_REPORT,JSON.stringify(report)+'\n');
});
