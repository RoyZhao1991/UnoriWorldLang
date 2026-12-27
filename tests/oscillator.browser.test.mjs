import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {ROOT} from './util.mjs';

test('V04 offline: scrub, branch from S0, modify after release, restore, answer twice and compare event order',async t=>{
  const file=join(ROOT,'examples/oscillator/main.wl');
  const c=compile(file,{portable:true,release:true});
  const html=webPage(c);
  assert.equal(c.meta.batches.length,0);
  const dir=mkdtempSync(join(tmpdir(),'wl-osc-'));
  const browser=await launch({developer:false,width:1280,height:720});
  t.after(async()=>{await browser.close();rmSync(dir,{recursive:true,force:true});});
  const path=join(dir,'oscillator.html');
  writeFileSync(path,html);
  const p=await browser.page('about:blank');
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await p.cdp('Page.navigate',{url:pathToFileURL(path).href});await p.ready();
  const state=()=>p.ev('wl.io.state()');
  const events=()=>p.ev('wl.io.events()');
  async function send(action,key,args={}) {
    const r=await p.ev(`(()=>{
      const {generation,revision,branch}=wl.io.state();
      return wl.io.command({generation,revision,branch,source:'user',expires:Date.now()+10000,
        ...${JSON.stringify({action,key,id:crypto.randomUUID(),units:{mass:'kg',stiffness:'N/m',displacement:'m',switchAt:'s'},...args})}})
    })()`);
    assert.equal(r.status,'applied',JSON.stringify(r));
  }
  async function wait(predicate) {
    assert.ok(await p.until('(()=>{const s=wl.io.state(),o=s.outputs;return '+predicate+'})()'),predicate);
  }
  async function click(x,y) {
    await p.mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:1});
    await p.mouse('mouseReleased',x,y,{button:'left',buttons:0,clickCount:1});
  }
  await wait('o.sampleCount===1');
  await send('save','S0');
  await send('jump','release',{at:2});
  await wait('o.sampleTime===1');
  const original=await state();
  await send('save','one');
  assert.ok(original.outputs.experiment[0]<0);
  await send('set',null,{changes:{switchAt:1,zeta:1.8}});
  await wait('o.ratio>1.7');
  assert.deepEqual((await state()).outputs.experiment,original.outputs.experiment);
  await send('fork','alternate',{from:'S0'});
  await send('set',null,{changes:{zeta:1.8}});
  await send('jump','release',{at:2});
  await wait('o.sampleTime===1&&o.experiment[0]>o.reference[0]');
  const modified=await state();
  assert.deepEqual(modified.outputs.reference,original.outputs.reference);
  assert.notDeepEqual(modified.outputs.experiment,original.outputs.experiment);
  assert.equal(modified.branch,'alternate');
  await send('restore','one');
  const restored=await state();
  for(const key of ['branch','chapter','time','values','outputs','focus','owners'])assert.deepEqual(restored[key],original[key]);
  await click(288,557);
  await wait('o.ratio===1');
  assert.ok(await p.until('document.querySelector("#hud").textContent.includes("临界阻尼使小车")'));
  await click(915,280);
  await wait('Math.abs(o.sampleTime-2)<.01');
  await click(1157,564);
  await wait('o.ratio<.2&&o.sampleTime===1');
  await send('jump','release',{at:3.95});
  await send('speed',null,{value:6});
  await send('resume');
  await wait('s.chapter==="choose"&&s.blocked&&s.paused');
  const waiting=await state();
  await send('save','question');
  assert.equal((await events()).filter(e=>e.id==='halfway').length,1);
  for (const [id,chapter] of [['less','under'],['more','over']]) {
    await send('restore','question');
    assert.equal((await state()).time,waiting.time);
    const xy=await p.ev(`(()=>{const b=document.querySelector('[data-id="${id}"]').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`);
    await click(...xy);
    await wait('s.chapter==="'+chapter+'"');
    await send('pause');
    const s=await state();
    assert.equal(s.values.testOver,chapter==='over');
    assert.ok(Math.abs(s.values.zeta-(chapter==='under'?.2:1.8))<1e-5);
    await send('next');
    assert.equal((await state()).chapter,'result');
    assert.deepEqual((await events()).map(e=>e.id).slice(-4),['choose','trial',chapter,'result']);
    await send('jump','result',{at:7.9});
    await send('resume');
    await wait('s.blocked&&s.chapter==="result"&&o.sampleTime===4');
  }
  await send('restore','question');
  await send('set',null,{changes:{testOver:false}});
  await send('resume');
  await wait('s.chapter==="under"');
  await send('pause');
  assert.equal((await events()).filter(e=>e.id==='under').length,1);
  assert.deepEqual(p.errors(),[]);
});
