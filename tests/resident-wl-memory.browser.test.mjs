import test from 'node:test';
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {mem,src} from './util.mjs';
import {accounting,buildRoute,routeServer,sample} from './resident-wl-fixture.mjs';

test('03.08 live WL receives real patch, texture and indexed geometry allocations and enforces host bytes',async t=>{
  const c=compile(mem,{...src(accounting),portable:true});
  const server=await routeServer(c);
  t.after(()=>server.close());
  const b=await launch({width:640,height:360,developer:false});
  t.after(()=>b.close());
  const p=await server.open(b,'offline',true);
  assert.ok(await p.until('wl.io.read().geometry[0]>0 && wl.io.read().resources[0]>0 && wl.io.read().resources[1]>0'));
  const result=await p.ev(`(()=>{
    wl.stop();
    const r=wl.renderer,g=r.geometry,t=Object.values(r.textures.stats);
    const m=wl.world.metrics();
    return {geom:g,actual:wl.io.read(),patch:r.patches.residentBytes+r.patches.indexBytes,
      tex:t.reduce((total,item)=>total+item.bytes,0),metrics:m.bytes,
      host:m.geometryHostBytes,known:m.gpuKnownBytes,trap:wl.trap,errors:r.errors};
  })()`);
  const {geom,actual,patch,tex,metrics,host,known}=result;
  const mib=bytes=>Math.fround(bytes/1048576);
  t.diagnostic(JSON.stringify(result));
  assert.equal(metrics.patches,patch);
  assert.equal(metrics.textures,tex);
  assert.equal(known,Object.values(metrics).reduce((a,b)=>a+b,0));
  assert.deepEqual(actual.geometry,[mib(geom.active),mib(geom.capacity),mib(host),0]);
  assert.deepEqual(actual.resources,[mib(tex),mib(patch),mib(known)]);
  assert.equal(host,geom.hostBytes);
  assert.ok(host>geom.backing);
  assert.equal(result.trap,null);
  assert.deepEqual([...result.errors,...p.errors()],[]);
  const tooSmall=accounting.replace('geometryHostBytes:1048576','geometryHostBytes:'+(host-1));
  server.pages.set('small',webPage(compile(mem,{...src(tooSmall),portable:true})));
  const budgetError=new RegExp('requires '+host+' host bytes, geometryHostBytes limit '+(host-1));
  const rejected=await b.page('http://127.0.0.1:'+server.port+'/small?size=640x360&manual=1');
  await assert.rejects(rejected.ready(),budgetError);
  // A failed prewarm destroys its device. Wait for the device-loss
  // notification and the next browser tasks before checking the message.
  await rejected.ev('new Promise(done=>setTimeout(()=>done(true),200))');
  assert.match(await rejected.ev('document.getElementById("boot").textContent'),budgetError);
  assert.deepEqual(await rejected.ev('[wl.ready,wl.lost,wl.recovered]'),[false,0,0]);
  assert.equal(rejected.log.some(row=>row.text.includes('GPU device lost, rebuilding')),false);
});

test('03.08 detail pending excludes a cancelled page, a failed page and an earlier attempt after retry',async t=>{
  const server=await routeServer(buildRoute());
  t.after(()=>server.close());
  const b=await launch({width:640,height:360,developer:false});
  t.after(()=>b.close());
  const p=await server.open(b);
  await sample(p);
  server.held.add(1);
  const loading=await sample(p,1,false);
  assert.equal(loading.detail.pending,1);
  assert.equal(await p.ev('wl.world.metrics().detailPending'),1);
  assert.equal((await sample(p,47)).detail.pending,0);
  server.unblock();
  server.bad.add(1);
  const failed=await sample(p,1);
  assert.equal(failed.detail.failed,1);
  assert.equal(failed.detail.pending,0);
  server.bad.clear();
  assert.equal((await sample(p,47)).detail.failed,0);
  const done=await sample(p,1);
  assert.equal(done.detail.failed,0);
  assert.equal(done.detail.pending,0);
  assert.deepEqual(done.status,[2,2,0]);
  assert.deepEqual([...p.errors(),...await p.ev('wl.renderer.errors')],[]);
  assert.equal(await p.ev('wl.trap'),null);
});
