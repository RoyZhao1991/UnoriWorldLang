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
  damage=true;
  const bad=await open();
  const fallback=await close(bad);
  assert.ok(stats(fallback).std>6);
  assert.ok(await bad.ev('wl.prog.sections.detail.stats.failed>0'));
  for(const page of [p,q,bad]){
    assert.equal(await page.ev('wl.trap'),null);
    assert.deepEqual([...page.errors(),...await page.ev('wl.renderer.errors')],[]);
  }
});
