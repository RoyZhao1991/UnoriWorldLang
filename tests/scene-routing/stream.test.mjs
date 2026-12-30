import {readFileSync} from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {player} from './player.mjs';
const dir=fileURLToPath(new URL('.',import.meta.url));
const digest=b=>createHash('sha256').update(b).digest('hex');
const section=(m,id)=>WebAssembly.Module.customSections(m,'world.'+id);
function unpack(html){
  const bytes=Buffer.from(html.match(/id="program">([^<]+)</)[1],'base64');
  return new WebAssembly.Module(bytes[0]===31?gunzipSync(bytes):bytes);
}
for(const release of [false,true]){
  const c=compile(resolve(dir,'root.wl'),{portable:true,release});
  const image=Buffer.from(c.wasm);
  const chunks=new Map();
  const store=b=>{const name=digest(b)+'.wlp';chunks.set(name,b);return name;};
  const offline=webPage(c);
  const html=webPage(c,store);
  assert.equal(chunks.size,1);
  const [[name,bytes]]=chunks;
  assert.notEqual(html,offline);
  assert.equal(offline,webPage(c));
  assert.deepEqual(image,Buffer.from(c.wasm));
  const a=unpack(offline),b=unpack(html);
  assert.equal(section(b,'scene.1').length,0);
  assert.deepEqual(gunzipSync(bytes),Buffer.from(section(a,'scene.1')[0]));
  for(const field of ['meta','wgsl','dfg','light','transfer','vertices','indices','parents'])
    assert.deepEqual(section(a,field),section(b,field));
  assert.deepEqual(WebAssembly.Module.exports(a),WebAssembly.Module.exports(b));
  assert.equal(offline.match(/const linkedBuild="([^"]+)"/)[1],html.match(/const linkedBuild="([^"]+)"/)[1]);
  const wrong=new Map(c.sceneRanges);
  const span=c.sceneRanges.get('world.scene.1');
  wrong.set('world.scene.1',{...span,begin:span.begin+1});
  assert.throws(()=>webPage({...c,sceneRanges:wrong},store),/Missing linked section/);
  assert.throws(()=>webPage(c,()=>''),/content-addressed/);
  const expected=await player(offline,{manual:!release}),actual=await player(html,{manual:!release});
  const report=()=>actual.wl.scenes.report();
  assert.equal(report().pages.requests,0);
  const original=actual.nodes.gpu,initial=report().device.bytes;
  let reply;
  actual.context.crypto=webcrypto;
  actual.context.fetch=(url,init)=>{assert.equal(url,name);return reply(init.signal);};
  if(release){
    assert.equal(actual.wl.checkScene,undefined);
    assert.ok(!html.includes('Scene preflight')&&!html.includes('tx.verified'));
  }else{
    reply=()=>new Response(bytes);
    await assert.rejects(actual.wl.checkScene(0),/Invalid scene/);
    await assert.rejects(actual.wl.checkScene(1.5),/Invalid scene/);
    await assert.rejects(actual.wl.checkScene(4),/Invalid scene/);
    assert.equal(await actual.wl.checkScene(1),true);
    assert.equal(report().current,0);
    assert.equal(report().changes,0);
    assert.equal(report().device.scenes,1);
    assert.equal(report().device.bytes,initial);
    assert.equal(actual.nodes.gpu,original);
    assert.equal(await expected.wl.checkScene(1),true);
  }
  async function step(p,code){
    p.dispatch('keyup',{code,preventDefault(){}});p.key(code);
    if(release)await p.step();
    else p.wl.step(1);
  }
  async function choose(p,code){await step(p,code);await p.wl.scenes.settled();}
  for(const [failure,code] of [
    [()=>new Response(null,{status:404}),'SCENE_HTTP'],
    [()=>new Response(null,{status:204}),'SCENE_PAGE'],
    [()=>new Response(Buffer.concat([bytes,Buffer.of(1)])),'SCENE_PAGE'],
    [()=>new Response(bytes.subarray(1)),'SCENE_PAGE'],
    [()=>{const x=Buffer.from(bytes);x[0]^=1;return new Response(x);},'SCENE_PAGE']
  ]){
    reply=failure;
    await choose(actual,'Digit1');
    assert.equal(report().current,0);
    assert.equal(report().lastError.code,code);
    assert.equal(report().device.bytes,initial);
    assert.equal(actual.nodes.gpu,original);
    await choose(actual,'KeyR');
  }
  const pending=Promise.withResolvers();
  reply=signal=>new Promise((ok,fail)=>{
    signal.addEventListener('abort',()=>fail(signal.reason),{once:true});
    pending.resolve();
  });
  await step(actual,'Digit1');await pending.promise;
  await choose(actual,'KeyR');
  assert.equal(report().pages.aborted,1);
  assert.equal(report().device.bytes,initial);
  assert.equal(actual.nodes.gpu,original);
  // A transport is allowed to disregard cancellation. A stale failure must
  // not delay a new selection, undo a later success or escape as a rejection.
  const started=Promise.withResolvers(),late=Promise.withResolvers();
  reply=()=>{started.resolve();return late.promise;};
  await step(actual,'Digit1');await started.promise;
  await choose(actual,'KeyR');
  assert.equal(report().staging,null);
  assert.equal(report().current,0);
  reply=()=>new Response(bytes);
  for(const code of ['Digit1','Digit0','Digit1']){
    await choose(actual,code);await choose(expected,code);
    if(report().changes===1){
      const before=report().rejected;
      late.reject(Error('stale transport'));
      await new Promise(done=>setImmediate(done));
      assert.equal(report().rejected,before);
    }
    assert.equal(report().current,+code.at(-1));
    assert.equal(JSON.stringify(actual.wl.io.read()),JSON.stringify(expected.wl.io.read()));
    assert.equal(actual.nodes.hud.children[1].textContent,expected.nodes.hud.children[1].textContent);
    assert.equal(report().device.bytes,expected.wl.scenes.report().device.bytes);
    assert.equal(actual.opened.length,1);
  }
  const {requests,ready,failed,aborted}=report().pages;
  assert.deepEqual([requests,ready,failed,aborted],[release?9:10,release?2:3,5,2]);
  console.log({release,inline:Buffer.byteLength(offline),streamed:Buffer.byteLength(html),child:bytes.byteLength,requests,ready,failed,aborted});
}
