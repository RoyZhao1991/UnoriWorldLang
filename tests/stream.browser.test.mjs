import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {launch,stats,diff} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT} from './util.mjs';

test('HTTP refinement is demand-driven, tolerant of a missing page and identical to offline',async t=>{
  const c=compile(join(ROOT,'examples/nightport/main.wl'),{portable:true});
  const files=new Map(),requests=[];
  const html=webPage(c,bytes=>{
    const path=createHash('sha256').update(bytes).digest('hex')+'.wlp';
    files.set('/'+path,bytes);
    return path;
  });
  const offline=webPage(c);
  assert.ok(files.size>1 && html.length<offline.length);
  let damage=false,hold=true;
  const deferred=[];
  const server=createServer((req,res)=>{
    const url=req.url.split('?')[0];
    if(url==='/' || url==='/offline') {
      res.writeHead(200,{'content-type':'text/html'});
      res.end(url==='/'?html:offline); return;
    }
    if(!files.has(url)){res.writeHead(204);res.end();return;}
    requests.push(url);
    const send=()=>res.end(damage?Buffer.alloc(files.get(url).length):files.get(url));
    if(hold)deferred.push(send);else send();
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  t.after(()=>{server.closeAllConnections();server.close();});
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  async function open(path=''){
    const p=await b.page(`http://127.0.0.1:${server.address().port}/${path}?manual=1&size=1280x720`);
    await p.ready(20000);
    return p;
  }
  const p=await open();
  const info=()=>p.ev('wl.prog.sections.detail.stats');
  const first=await info();
  assert.equal(first.ready,0);
  assert.ok(first.requested<first.total);
  assert.equal(await p.ev('wl.trap'),null);
  hold=false;deferred.forEach(send=>send());
  const low=await p.pixels();
  assert.ok(stats(low).std>6);
  assert.equal((await info()).failed,0);
  const q=await open('offline');
  assert.equal(diff(low,await q.pixels()).max,0);
  const close=async page=>{
    await page.ev('wl.opts({lod:0});wl.frame(0.5)');
    return page.pixels();
  };
  const high=await close(p);
  assert.ok((await info()).ready>first.requested);
  assert.equal(diff(high,await close(q)).max,0);
  const n=requests.length;
  await close(p);
  assert.equal(requests.length,n);
  assert.equal(new Set(requests).size,n);
  t.diagnostic(JSON.stringify({initial:first,refined:await info(),htmlBytes:Buffer.byteLength(html),
    offlineBytes:Buffer.byteLength(offline),detailBytes:[...files.values()].reduce((a,x)=>a+x.length,0)}));
  // Hold fine pages until the camera has stopped. The live player must
  // animate to full detail even if Wasm reuses its static visibility list.
  hold=true;deferred.length=0;
  const live=await b.page(`http://127.0.0.1:${server.address().port}/?lod=0&size=1280x720`);
  await live.ready(30000);
  const start=await live.ev(`(()=>{
    wl.stop();wl.frame(.5);
    window.now=1000;performance.now=()=>window.now;
    return wl.prog.sections.detail.stats;
  })()`);
  assert.ok(start.requested>0 && !start.ready);
  hold=false;deferred.forEach(send=>send());
  assert.ok(await live.until('wl.prog.sections.detail.stats.ready==='+start.requested,15000));
  const samples=await live.ev(`[0,40,80,120,160,200].map(t=>{
    window.now=1000+t;
    const drawn=wl.frame(.5),{i32,f32,meta:{layout:L}}=wl.prog;
    const n=i32[L.n_visible.addr>>2],a=L.morph.addr>>2;
    return {drawn,max:f32.subarray(a,a+n).reduce((a,b)=>Math.max(a,b),0)};
  })`);
  await live.settle();
  const fixed=await live.pixels(.5);
  await live.ev('wl.opts({lod:1});wl.frame(.5);wl.opts({lod:0})');
  const settled=diff(fixed,await live.pixels(.5));
  t.diagnostic(JSON.stringify({samples,settled}));
  assert.equal(settled.max,0);
  assert.ok(samples.every(s=>s.max===0));
  assert.deepEqual(samples.map(s=>s.drawn),[true,true,true,true,true,false]);
  damage=true;
  const bad=await open();
  const fallback=await close(bad);
  assert.ok(stats(fallback).std>6);
  assert.ok(await bad.ev('wl.prog.sections.detail.stats.failed>0'));
  for(const page of [p,q,bad,live]){
    assert.equal(await page.ev('wl.trap'),null);
    assert.deepEqual([...page.errors(),...await page.ev('wl.renderer.errors')],[]);
  }
});
