import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {withManualPage,checkPage} from '../src/chrome.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

test('an unusable scene page fails GPU preflight and does not displace a running world',async()=>{
  const entry=fileURLToPath(new URL('./scene-routing/root.wl',import.meta.url));
  const chunks=new Map();
  const html=webPage(compile(entry,{portable:true}),bytes=>{
    const name=createHash('sha256').update(bytes).digest('hex')+'.wlp';
    chunks.set(name,bytes);return name;
  });
  assert.equal(chunks.size,1);
  const [[name,bytes]]=chunks;
  const damaged=Buffer.from(bytes);
  damaged[0]^=1;
  chunks.set(name,damaged);
  await assert.rejects(checkPage(html,chunks),/Scene 1.*SCENE_PAGE/);
  await withManualPage(html,async p=>{
    const scene=()=>p.ev('wl.scenes.report()');
    const press=async code=>{
      await p.key(code,true);await p.key(code,false);
      await p.ev('(async()=>{await wl.step(1);wl.frame(0);await wl.scenes.settled()})()');
    };
    const before=await scene();
    assert.equal(before.pages.requests,0);
    await press('Digit1');
    const failed=await scene();
    assert.equal(failed.lastError.code,'SCENE_PAGE');
    assert.equal(failed.current,0);
    assert.equal(failed.device.bytes,before.device.bytes);
    await press('Space');
    assert.equal(await p.ev('wl.io.read().localKeys'),1);
    await press('KeyR');
    chunks.set(name,bytes);
    await press('Digit1');
    const active=await scene();
    assert.equal(active.current,1);
    assert.equal(active.pages.requests,2);
    assert.equal(active.pages.ready,1);
    assert.equal(active.pages.failed,1);
    assert.equal(await p.ev('wl.io.read().localKeys'),0);
    assert.ok(await p.ev('document.getElementById("hud").textContent.includes("容量增长")'));
    await press('Digit0');
    const root=await scene();
    assert.equal(root.current,0);
    assert.equal(root.pages.requests,2);
    assert.equal(root.device.scenes,1);
    assert.equal(root.device.bytes,before.device.bytes);
  },{chunks});
});
