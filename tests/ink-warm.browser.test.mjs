// Exercise the same compiled work and the same simulation clock twice. Idle
// time is allowed only to give speculative jobs a chance to finish. This is
// an equivalence test, never a measurement of animation throughput.
import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {launch} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {observe} from './orbit-peer/observe.mjs';

async function capture(beat,readImage){
  const n=beat-wl.io.state().outputs.beat;
  if(n<0||wl.step(n)||!wl.frame(0))throw Error('Expected a fresh synchronous frame at '+beat);
  const {device}=wl.renderer,{width,height}=document.querySelector('canvas');
  const image=readImage?await readOrbit(device,width,height):null;
  const {meta,mem}=wl.prog,{outputs}=wl.io.state();
  const {addresses,count,field}=meta.imprints.find(b=>b.name==='figure');
  const ink=wl.io.imprint('figure');
  if(outputs.beat!==beat||outputs.status||outputs.fault||ink.status!==1||ink.text!==String(outputs.degree)||
     document.querySelector('[data-id=reading] [data-run=value]').textContent!==ink.text||
     wl.trap||wl.lost||wl.renderer.errors.length||wl.io.diagnose().length)
    throw Error('Invalid readout or simulation at '+beat);
  async function hash(slot,size){
    const bytes=new Uint8Array(mem.buffer,addresses[slot],size*16);
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
      b=>b.toString(16).padStart(2,'0')).join('');
  }
  const [points,profile,grid]=await Promise.all([
    hash('points',count),hash('profile',count),hash('field',field*field)
  ]);
  return {prefetched:ink.prefetched??0,frame:{beat,width,height,state:wl.hash(),text:ink.text,
    box:ink.box,clusters:ink.clusters,progress:ink.progress,transitions:ink.transitions,
    count,field,points,profile,grid,image}};
}

async function replay(browser,url,warm){
  const p=await browser.page('about:blank');
  try{
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await p.cdp('Page.addScriptToEvaluateOnNewDocument',{
      source:(warm?'':'window.Worker=undefined;')+'('+observe+')();'
    });
    await p.cdp('Page.navigate',{url});
    await p.ready(45000);
    await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
    assert.equal(await p.ev('typeof Worker==="function"'),warm);
    await p.ev('wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone().then(()=>true)');
    const initially=await p.ev('["shape","order","figure"].map(n=>wl.io.imprint(n).reads)');
    assert.deepEqual(initially,[1,1,1]);
    const frames=[];
    let hits=0;
    // Interrupt the 480 ms morph on rising readings, reverse when the heat
    // source turns off, then compare the actual glyph in flight and at rest.
    for(const beat of [8,14,22,34,72,535,555,569,927,1040,1051,1080]){
      if(warm&&!hits&&beat<=34)await browser.wait(250);
      if(beat===569){
        await p.cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:810,deviceScaleFactor:1,mobile:false});
        assert.ok(await p.until('document.querySelector("canvas").width===1440'));
      }
      const readImage=[72,555,1051,1080].includes(beat);
      const {frame,prefetched}=await p.ev('('+capture+')('+beat+','+readImage+')');
      assert.equal(frame.count,12288);assert.equal(frame.field,768);
      assert.equal(frame.width,beat<569?1280:1440);
      if(readImage)assert.ok(frame.image.coverage>0);
      frames.push(frame);hits=prefetched;
    }
    assert.deepEqual(p.errors(),[]);
    return {frames,hits};
  }finally{await p.close();}
}

test('offline numeric imprint prefetch preserves interrupted and reversed morphs, resize and HDR',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-ink-warm-')),page=join(dir,'work.html');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const work=join(ROOT,'examples/form-order');
  const c=compile(join(work,'main.wl'),{portable:true,assetNotices:[readFileSync(join(work,'fonts/OFL.txt'),'utf8')]});
  assert.deepEqual(c.diags.json(),[]);
  writeFileSync(page,webPage(c));
  const browser=await launch({width:1280,height:720,developer:false});
  t.after(()=>browser.close());
  const url=pathToFileURL(page).href+'?manual=1&quality=native';
  const cold=await replay(browser,url,false),warm=await replay(browser,url,true);
  assert.equal(cold.hits,0);assert.ok(warm.hits>0,'Expected at least one prefetched target to be used');
  for(const [i,f] of cold.frames.entries())assert.deepEqual(warm.frames[i],f,'beat '+f.beat);
  assert.equal(cold.frames[0].transitions,1,'no preliminary fallback-font morph');
  const at=beat=>cold.frames.find(f=>f.beat===beat);
  assert.deepEqual([8,14,22,34,535,555,569,1040,1080].map(n=>at(n).text),['25','25','26','27','41','40','39','30','30']);
  for(const n of [14,1051])assert.ok(at(n).progress>0&&at(n).progress<1);
  assert.equal(at(22).progress,0);
  assert.equal(at(1080).progress,1);
  assert.notEqual(at(14).points,at(8).points);
  assert.equal(at(14).grid,at(8).grid);
  assert.notEqual(at(22).grid,at(14).grid);
  t.diagnostic(JSON.stringify({prefetched:warm.hits,frames:cold.frames.length,images:cold.frames.filter(f=>f.image).length}));
});
