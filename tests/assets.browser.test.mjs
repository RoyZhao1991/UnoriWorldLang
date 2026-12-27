import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch,diff} from './browser.mjs';

test('offline imported GLB exposes separate part, color, finish, clock, joint and shape inputs',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-import-')), file=join(dir,'hinge.html');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(file,webPage(compile(join(ROOT,'examples/imported/main.wl'),{portable:true})));
  const browser=await launch({width:384,height:320,developer:false});
  t.after(()=>browser.close());
  const p=await browser.page('about:blank');
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await p.cdp('Page.navigate',{url:pathToFileURL(file).href+'?manual=1&size=384x320'});
  await p.ready();
  const base={seek:1,motion:false,visible3:true,color1:[.74,.77,.84,1],finish1:[.26,.36],offset3:[0,0,0],rotate2:[0,0,0],morph2_0:0};
  const shot=async changes=>{
    await p.ev('wl.io.write('+JSON.stringify({...base,...changes})+');wl.step(1)');
    await p.settle();
    return p.pixels();
  };
  const initial=await shot({});
  for(const changes of [{visible3:false},{color1:[1,0,0,1]},{finish1:[.9,.98]},{offset3:[.55,0,0]},
    {rotate2:[0,0,.6]},{morph2_0:-.8},{seek:2}]) {
    const delta=diff(initial,await shot(changes));
    assert.ok(changes.finish1?delta.meanAbs>.25:delta.pctOver16>.05,JSON.stringify({changes,delta}));
  }
  assert.ok(diff(initial,await shot({})).meanAbs<.1);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
});
