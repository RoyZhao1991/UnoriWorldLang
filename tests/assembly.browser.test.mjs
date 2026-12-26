import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {launch, diff, stats} from './browser.mjs';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

test('offline assemblies retain exact geometry, respond to input and reassemble in place',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-parts-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:1024,height:640,developer:false});
  t.after(()=>b.close());
  for(const name of ['atelier','impeller','nightport','fixture']){
    const path=join(ROOT,'examples',name,'main.wl');
    const raw=compile(path,{inspectParts:true}), plain=new WebAssembly.Module(raw.wasm);
    const file=join(dir,name+'.html');
    writeFileSync(file,webPage(compile(path,{portable:true})));
    const p=await b.page('about:blank');
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await p.cdp('Page.navigate',{url:pathToFileURL(file).href+'?manual=1&size=1024x640'});
    await p.ready(45000);
    await p.settle();
    assert.equal(await p.ev('navigator.onLine'),false);
    assert.deepEqual(await p.ev('performance.getEntriesByType("resource").map(e=>e.name)'),[]);
    const streaming=await p.ev('wl.prog.sections.detail?.stats ?? null');
    if(name==='nightport')assert.ok(streaming.ready<streaming.total && streaming.total>0);
    if(streaming)assert.equal(await p.ev('wl.prog.sections.detail.all().then(()=>wl.prog.sections.detail.stats.ready)'),streaming.total);
    for(const key of ['vertices','indices','parents',...(raw.meta.lightGrid?['light']:[]),...(raw.meta.transport?['transfer']:[])]){
      const bytes=WebAssembly.Module.customSections(plain,'world.'+key)[0];
      const sha=createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
      assert.equal(await p.ev(`crypto.subtle.digest('SHA-256',wl.prog.sections.${key}).then(x=>Array.from(new Uint8Array(x),n=>n.toString(16).padStart(2,'0')).join(''))`),sha);
    }
    const press=(key,ticks)=>p.ev(`wl.push('key',wl.prog.meta.keys.${key},1);wl.step(1);wl.push('key',wl.prog.meta.keys.${key},0);wl.step(${ticks});wl.frame(0.3)`);
    if(name==='impeller')await press('Space',2);
    if(name!=='fixture')await press('KeyH',1);
    const original=await p.pixels();
    assert.ok(stats(original).std>6,name);
    if(name==='nightport'){
      const count=raw.parts.reduce((n,r)=>n+r.instances,0);
      assert.equal(count,raw.meta.sourceInstances);
      const shop=raw.parts.find(e=>e.part==='main.Market').children;
      assert.equal(shop.length,16);
      assert.equal(raw.parts.filter(e=>e.part==='gt.Coupe').length,3);
      assert.equal(new Set(raw.meta.materials.map(m=>m.entry.fs)).size,raw.meta.materials.length);
      // Walk the full playable route through the input queue. No writes to
      // the camera, the trigger positions or the objective state.
      const travel=(key,n)=>p.ev(`wl.push('key',wl.prog.meta.keys.${key},1);wl.step(${n});wl.push('key',wl.prog.meta.keys.${key},0);wl.step(1);wl.frame(.5)`);
      for(const [i,steps,sign] of [[1,176,28],[2,216,-32],[3,290,25]]){
        await travel('KeyW',steps);
        const side=sign>0?'KeyD':'KeyA';
        await travel(side,Math.abs(sign));
        await press('KeyE',1);
        assert.equal(await p.ev('wl.state("main.stage")'),i);
        assert.ok(stats(await p.pixels()).std>6);
        await travel(sign>0?'KeyA':'KeyD',Math.abs(sign));
      }
      await press('KeyR',1);
      assert.equal(await p.ev('wl.state("main.stage")'),0);
    } else if(name==='fixture'){
      await p.ev("wl.push('pointer',0,0,0,0.23,0,0);wl.step(1);wl.frame(.5)");
      assert.ok(diff(original,await p.pixels()).pctOver16>5);
    } else {
      await press('KeyE',85);
      assert.equal(await p.ev('wl.state("main.travel")'),1);
      assert.ok(diff(original,await p.pixels()).pctOver16>3,name);
      await press('KeyE',85);
      assert.equal(await p.ev('wl.state("main.travel")'),0);
      assert.equal(diff(original,await p.pixels()).max,0,name+" must return to the same image");
      if(name==='atelier'){
        await press('KeyC',2);
        assert.ok(diff(original,await p.pixels()).pctOver16>3);
        await press('Digit7',2);
        assert.ok(stats(await p.pixels()).std>15);
      }
    }
    assert.equal(await p.ev('wl.trap'),null);
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
    assert.deepEqual(p.errors(),[]);
  }
});
