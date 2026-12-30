import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from '../src/chrome.mjs';
import {fixture,pack} from './scene-routing/maps.mjs';

test('linked device diagnostics preserve HDR, display, input, images and submitted work',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'wl-diag-scenes-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const file=join(folder,'test.html');
  writeFileSync(file,pack(fixture({w:65,h:33}),false,true).html);
  const b=await launch({developer:false,width:960,height:540});
  t.after(()=>b.close());
  const samples=[];
  for(const flag of [false,true]){
    const p=await b.page(pathToFileURL(file).href+'?manual=1&size=960x540'+(flag?'&diagnostics=1':''));
    await p.ready();
    const frames=[];
    for(const key of [null,'Space','Digit1','Space','Digit0']){
      if(key){
        await p.key(key,true);await p.key(key,false);
        await p.ev('(async()=>{await wl.step(1);await wl.scenes.settled()})()');
      }
      frames.push(await p.ev(`(async()=>{
        // The initial view and the published candidate can be unchanged.
        // Only an actual foreground submission qualifies for interaction.
        wl.frame(0);
        const rgba=await wl.pixels(0),hdr=await wl.renderer.readRadiance();
        // Include neither transient readback allocation in the settled pool.
        await wl.scenes.settled();
        const r=wl.scenes.report();
        const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
        return {scene:r.current,state:wl.hash(),outputs:wl.io.read(),work:wl.stats(),
          hdr:await hash(hdr.bytes),rgba:await hash(rgba),images:Object.values(wl.textures.stats),
          bytes:r.device.bytes,hits:r.device.hits};
      })()`));
    }
    assert.deepEqual(frames.map(f=>f.scene),[0,0,1,1,0]);
    if(flag){
      const d=await p.ev('wl.diagnostics()');
      assert.deepEqual(d.failures,[]);
      assert.deepEqual(d.uncaptured,[]);
      assert.equal(d.devices.length,1);
      const [device]=d.devices;
      assert.equal(device.modules.length,d.programs.modules);
      assert.ok(device.pipelines.length>0);
      assert.equal(device.pipelines.length,d.programs.render+d.programs.compute);
      assert.deepEqual(device.visits.map(r=>r.scene),[0,1,0]);
      assert.equal(d.textures.filter(r=>r.upload).length,1);
      assert.equal(d.textures.filter(r=>r.reuse).length,2);
      assert.equal(d.memory.scenePool.bytes,frames.at(-1).bytes);
      assert.equal(d.memory.linkedWasm,d.memory.wasm);
      const {firstAccepted:f,afterBatchSubmitReturnedAt:s,ttiMs}=d.interaction;
      assert.equal(f.kind,'key');
      assert.ok(f.at<=f.deliveryStartedAt&&f.deliveryStartedAt<=f.deliveredAt&&f.deliveredAt<=s);
      assert.equal(ttiMs,null);
      t.diagnostic(JSON.stringify({visits:device.visits.length,pipelines:device.pipelines.length,
        modules:device.modules.length,frames:frames.length,peak:d.memory.scenePool.peak}));
    }else assert.equal(await p.ev('typeof wl.diagnostics'),'undefined');
    samples.push(frames);
    await p.close();
  }
  assert.deepEqual(samples[0],samples[1]);
});
