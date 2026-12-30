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

// CDP synthesizes contacts. Capture, event ordering and rendering are
// Chromium's. No synthetic PointerEvent or hand-written capture shim.
test('offline touch input keeps separate owners across a crossing and cancels both',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-two-hands-'));
  t.after(()=>rmSync(dir,{recursive:true,maxRetries:5}));
  const file=join(dir,'controls.html');
  const c=compile(join(ROOT,'examples/two-hands/main.wl'),{portable:true,release:true});
  writeFileSync(file,webPage(c));
  const browser=await launch({width:1024,height:720,developer:false});
  t.after(()=>browser.close());
  const page=await browser.page(pathToFileURL(file).href);
  await page.ready();
  await page.cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:3});
  const contacts=(type,pts)=>page.cdp('Input.dispatchTouchEvent',{
    type,touchPoints:pts.map(([id,x,y])=>({id,x,y}))
  });
  const expect=async (a,f)=>{
    const state='wl.io.read()';
    const wanted='(({amplitude:a,frequency:f})=>Math.abs(a-'+a+')<1e-5&&Math.abs(f-'+f+')<1e-5)('+state+')';
    assert.ok(await page.until(wanted),JSON.stringify({a,f,got:await page.ev(state),errors:page.errors()}));
  };
  await expect(.6,2);
  const left=[7,170,240],right=[19,840,480];
  await contacts('touchStart',[left]);
  await expect(.75,2);
  await contacts('touchStart',[left,right]);
  await expect(.75,2);
  await contacts('touchMove',[[7,760,480],[19,240,120]]);
  await expect(.25,5);
  await contacts('touchCancel',[]);
  await expect(.6,2);
  // Browser touch identifiers are immediately reusable. A new contact
  // on the other side must operate the new control.
  await contacts('touchStart',[[7,740,240]]);
  await expect(.6,4);
  await contacts('touchEnd',[]);
  await contacts('touchStart',[[19,120,600]]);
  await expect(0,4);
  await contacts('touchEnd',[]);
  await page.cdp('Emulation.setTouchEmulationEnabled',{enabled:false});
  await page.mouse('mousePressed',240,360,{button:'left',buttons:1,clickCount:1});
  await expect(.5,4);
  await page.mouse('mouseReleased',240,360,{button:'left',buttons:0,clickCount:1});
  assert.deepEqual(page.errors(),[]);
});
