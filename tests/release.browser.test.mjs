import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {signArtifact, checkFile} from '../src/signature.mjs';
import {launch} from './browser.mjs';
import {mem,src,ROOT} from './util.mjs';

const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'P-256'});
async function open(t, scene, options, flags = []) {
  const dir = mkdtempSync(join(tmpdir(),'wl-signed-view-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path = join(dir,'page.html');
  const c = compile(scene,{...options,portable:true,release:true});
  writeFileSync(path,signArtifact(webPage(c),privateKey));
  assert.equal(checkFile(path,publicKey).status,'VERIFIED');
  const b=await launch({developer:false,width:640,height:360,flags});
  t.after(()=>b.close());
  const p=await b.page(pathToFileURL(path).href);
  await p.ready();
  assert.deepEqual(await p.ev('Object.keys(wl).sort()'),c.meta.ports?['io','ready']:['ready']);
  assert.deepEqual(await p.ev('performance.getEntriesByType("resource").map(x=>x.name)'),[]);
  return p;
}

test('signed vector playback accepts keys and public ports without inspector or GPU',async t=>{
  const p=await open(t,mem,src('input phase:i32=0\noutput result:i32=0\nstate counter:i32=2\non key "KeyA" down {counter+=1}\non tick(_dt){result=counter+phase}\non view(_a){text(vec2(0.0),14.0,vec4(1.0),LEFT,"Hello")}'),['--disable-gpu','--disable-webgpu']);
  await p.ev('wl.io.write({phase:40})');
  assert.ok(await p.until('wl.io.read().result===42 && hud.textContent.includes("Hello")'));
  await p.key('KeyA',true); await p.key('KeyA',false);
  assert.ok(await p.until('wl.io.read().result===43'));
  assert.deepEqual(p.errors(),[]);
});
test('signed release draws interactive GPU content and preserves the public surface',async t=>{
  const p=await open(t,join(ROOT,'examples/nightport/main.wl'));
  const visible = 'document.getElementById("hud").textContent.includes("夜港")';
  assert.ok(await p.until(visible));
  for (const expected of [false,true]) {
    await p.key('KeyH',true); await p.key('KeyH',false);
    assert.ok(await p.until(visible+'==='+expected));
  }
  assert.ok(await p.ev('document.getElementById("trap").hidden'));
  assert.deepEqual(p.errors(),[]);
});
