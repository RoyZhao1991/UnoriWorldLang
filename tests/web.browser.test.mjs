// All files start cold and offline. Do not launch a preview server for these tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch } from './browser.mjs';
import { FILM, GAME, ROOT } from './util.mjs';
import { webPage } from '../src/web.mjs';
import { compile } from '../src/compile.mjs';

async function offline(t, entry, {flags=[], width=1280,height=720} = {}) {
  const dir = mkdtempSync(join(tmpdir(),'worldlang-web-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path = join(dir,'放映 页面.html');
  writeFileSync(path,webPage(compile(entry,{portable:true})));
  const b=await launch({width,height,developer:false,flags});
  t.after(()=>b.close());
  const p=await b.page('about:blank');
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await p.cdp('Page.navigate',{url:pathToFileURL(path).href});
  await p.ready(45000);
  assert.equal(await p.ev('navigator.onLine'),false);
  assert.deepEqual(await p.ev('performance.getEntriesByType("resource").map(e=>e.name)'),[]);
  assert.equal(await p.ev('hud.localName'),'svg');
  return {p, b};
}
const press=async(p,key)=>{ await p.key(key,true); await p.key(key,false); };
const click=async(p,x,y)=>{ await p.mouse('mousePressed',x,y,{button:'left',buttons:1}); await p.mouse('mouseReleased',x,y,{button:'left'}); };
const expect=async(p,cond)=>assert.ok(await p.until(cond,7000),cond);
test('a vector-only program handles navigation and dragging offline with GPU disabled', async t=>{
  const {p}=await offline(t,join(ROOT,'examples/binary/main.wl'),{flags:['--disable-gpu','--disable-webgpu']});
  assert.equal(await p.ev('!!wl.renderer'),false);
  await expect(p,'hud.textContent.includes("双星之舞")');
  await p.mouse('mousePressed',192,441,{button:'left',buttons:1});
  await p.mouse('mouseMoved',435,441,{buttons:1});
  await p.mouse('mouseReleased',435,441,{button:'left'});
  await expect(p,'wl.state("main.ratio") > 3.98 && hud.textContent.includes("3.99")');
  await click(p,1130,657);
  await expect(p,'wl.state("main.chapter")===1');
  await click(p,70,441);
  await expect(p,'hud.textContent.includes("0.50 年")');
  await press(p,'ArrowRight');
  await expect(p,'wl.state("main.chapter")===2');
  await click(p,85,651);
  await expect(p,'wl.state("main.paused")===1');
  await press(p,'KeyR');
  await expect(p,'wl.state("main.ratio")===2 && wl.state("main.chapter")===0');
  await p.cdp('Emulation.setDeviceMetricsOverride',{width:960,height:720,deviceScaleFactor:2,mobile:false});
  await expect(p,'gpu.clientHeight===540');
  await click(p,774,125);
  await expect(p,'wl.state("main.chapter")===1');
  assert.equal(await p.ev('wl.trap'),null); assert.deepEqual(p.errors(),[]);
});
test('an offline film keeps vector text at the same output size across display scales', async t=>{
  const {p}=await offline(t,FILM);
  await p.ev('wl.stop()'); await p.ev('wl.restart()');
  await p.ev('wl.step(240);wl.frame(0)');
  const hash=await p.ev('wl.hash()');
  for (const d of [1,2,4]) {
    await p.cdp('Emulation.setDeviceMetricsOverride',{width:1920/d,height:1080/d,deviceScaleFactor:d,mobile:false});
    await expect(p,'gpu.width===1920 && gpu.height===1080');
    await p.ev('wl.frame(0)');
    const h = await p.ev('hud.querySelector("text").getBoundingClientRect().height*devicePixelRatio');
    assert.ok(h>55 && h<95);
    assert.equal(await p.ev('wl.hash()'),hash);
  }
  await p.ev('wl.start()'); await press(p,'Space');
  await expect(p,'!wl.state("main.playing")');
  await press(p,'ArrowRight'); await expect(p,'wl.state("main.t")>8.9');
  assert.deepEqual(p.errors(),[]);
});
test('the packaged game runs locally, takes input and resets', async t=>{
  const {p}=await offline(t,GAME);
  const a=await p.ev('wl.state("main.body")');
  await p.key('KeyW',true);
  await expect(p,`Math.abs(wl.state("main.body")[2]-(${a[2]}))+Math.abs(wl.state("main.body")[0]-(${a[0]}))>0.5`);
  await p.key('KeyW',false);
  await press(p,'KeyR'); await expect(p,'wl.state("main.time_left")>89');
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  assert.deepEqual(p.errors(),[]);
});

test('Nightport works offline, requires proximity, connects three beacons and restarts',async t=>{
  const {p}=await offline(t,join(ROOT,'examples/nightport/main.wl'));
  await p.ev('wl.stop();wl.restart()');
  async function move(code,ticks=1){
    await p.key(code,true);
    await p.ev(`wl.step(${ticks})`);
    await p.key(code,false);
    return p.ev('wl.step(1);wl.frame(0);wl.state("main.stage")');
  }
  assert.equal(await move('KeyE'),0);
  await move('KeyW',170); await move('KeyD',42);
  assert.equal(await move('KeyE'),1);
  assert.equal(await move('KeyE'),1);
  await move('KeyA',43);await move('KeyW',216);await move('KeyA',48);
  assert.equal(await move('KeyE'),2);
  await move('KeyD',45);await move('KeyW',293);await move('KeyD',40);
  assert.equal(await move('KeyE'),3);
  assert.match(await p.ev('hud.textContent'),/港区已重新联网/);
  assert.equal(await move('KeyR'),0);
  assert.ok(await p.ev('wl.prog.meta.labels.includes("NIGHTPORT")'));
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  assert.deepEqual(p.errors(),[]);
});
