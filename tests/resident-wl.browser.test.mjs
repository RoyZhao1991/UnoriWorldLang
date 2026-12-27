import test from 'node:test';
import assert from 'node:assert/strict';
import {launch,diff,stats} from './browser.mjs';
import {webPage} from '../src/web.mjs';
import {buildRoute,routeServer,sample} from './resident-wl-fixture.mjs';

const route=buildRoute();

async function fixture(t){
  const server=await routeServer(route);
  t.after(()=>server.close());
  const b=await launch({width:640,height:360,developer:false});
  t.after(()=>b.close());
  return {server,open:(key,live)=>server.open(b,key,live)};
}
async function healthy(p){
  assert.equal(await p.ev('wl.trap'),null);
  assert.deepEqual([...p.errors(),...await p.ev('wl.renderer.errors')],[]);
}

test('03.04/06 HTTP prediction, late fallback, GPU eviction and return match offline rendering',async t=>{
  const {server,open}=await fixture(t);
  const p=await open(),offline=await open('offline');
  const start=await sample(p);
  assert.deepEqual(server.requests,[0]);
  assert.deepEqual(start.status,[2,0,0]);
  assert.equal(start.detail.total,3);
  server.held.add(1);
  const queued=await sample(p,1,false);
  assert.deepEqual(queued.previous,[2,0,0]);
  assert.deepEqual(queued.want,[1,1,0]);
  assert.deepEqual(queued.status,[2,1,0]);
  assert.equal(queued.draws,1);
  const late=await sample(p,11,false);
  assert.equal(late.draws,2);
  assert.deepEqual(late.previous,[2,1,0]);
  assert.deepEqual(late.status,[2,1,0]);
  // wl.pixels() waits for refinement. Read the rendered coarse frame directly.
  await p.ev('wl.renderer.readback(0).then(data=>{window.coarse=data})');
  server.unblock();
  const ready=await sample(p);
  assert.deepEqual(ready.status,[2,2,0]);
  assert.deepEqual(server.requests,[0,1]);
  assert.ok(ready.gpu.active>late.gpu.active);
  const changed=await p.ev('wl.renderer.readback(0).then(data=>data.reduce((n,v,i)=>n+(v!==coarse[i]),0))');
  assert.ok(changed>0);
  const states=[ready];
  for(const [leg,status] of [[20,[0,2,0]],[25,[0,2,2]],[36,[0,2,2]],[48,[0,0,2]],
    [49,[0,2,2]],[68,[0,2,0]],[73,[2,2,0]],[96,[2,0,0]]]){
    const s=await sample(p,leg-states.at(-1).leg);
    assert.deepEqual(s.status,status,'step '+leg);
    assert.ok(s.gpu.active>0&&s.gpu.active<=s.gpu.capacity&&s.gpu.capacity<=route.meta.universe.geometryBytes);
    if([25,49,73].includes(leg))assert.equal(s.draws,1);
    states.push(s);
  }
  const [both,one,next,seam,end,,,back,last]=states;
  assert.ok(one.gpu.active<both.gpu.active&&one.gpu.capacity<both.gpu.capacity);
  assert.ok(one.gpu.evictions>0&&one.gpu.rebuilds>both.gpu.rebuilds);
  assert.equal(one.detail.evicted,1);
  assert.equal(next.gpu.uploaded,seam.gpu.uploaded);
  assert.ok(end.gpu.active<next.gpu.active);
  assert.ok(back.gpu.uploaded>end.gpu.uploaded);
  assert.equal(last.gpu.active,start.gpu.active);
  assert.equal(last.detail.evicted,4);
  assert.equal(last.detail.requested,5);
  assert.equal(last.detail.ready,1);
  assert.deepEqual(server.requests,[0,1,2,1,0]);
  const results=[];
  for(const steps of [0,12,24,12,48]){
    const a=await sample(p,steps),b=await sample(offline,steps);
    assert.deepEqual(a.status,b.status);
    await p.settle();await offline.settle();
    const image=await p.pixels(),delta=diff(image,await offline.pixels());
    assert.equal(delta.max,0);
    assert.ok(stats(image).std>6);
    results.push({leg:a.leg,max:delta.max});
  }
  t.diagnostic(JSON.stringify({start,late,changed,one,next,last,results}));
  await healthy(p);await healthy(offline);
});

test('03.06 damaged pages preserve coarse terrain, then retry after leaving the cell',async t=>{
  const {server,open}=await fixture(t);
  server.bad.add(1);
  const p=await open();
  const failed=await sample(p,24);
  assert.deepEqual(failed.status,[0,-1,0]);
  assert.equal(failed.detail.failed,1);
  const coarse=await p.pixels();
  assert.ok(stats(coarse).std>6);
  server.bad.clear();
  const away=await sample(p,24);
  assert.equal(away.detail.failed,0);
  assert.deepEqual((await sample(p,24)).status,[0,2,0]);
  const delta=diff(coarse,await p.pixels());
  assert.ok(delta.max>0);
  assert.equal(server.requests.filter(i=>i===1).length,2);
  t.diagnostic(JSON.stringify({failed,delta}));
  await healthy(p);
});

test('03.06 live arrival morphs for 160 ms while WL stays at the same camera',async t=>{
  const {server,open}=await fixture(t);
  for(const id of [0,1,2])server.held.add(id);
  const p=await open('http',true);
  const state=await p.ev(`(()=>{
    wl.stop();wl.step((96-wl.state('resident.leg'))%96);wl.frame(0);
    window.now=1000;performance.now=()=>window.now;
    return wl.state('resident.status');
  })()`);
  assert.deepEqual(state,[1,0,0]);
  server.unblock();
  assert.ok(await p.until('wl.prog.sections.detail.stats.ready===1',15000));
  const weights=await p.ev(`[0,40,80,120,160].map(t=>{
    window.now=1000+t;
    const morph=wl.prog.sections.detail.request();
    wl.frame(0);
    return morph ? new Float32Array(morph.buffer)[0] : 0;
  })`);
  assert.deepEqual(weights,[1,.84375,.5,.15625,0]);
  assert.deepEqual(await p.ev('wl.state("resident.status")'),[2,0,0]);
  t.diagnostic(JSON.stringify({weights}));
  await healthy(p);
});

test('03.08 budget refuses speculative uploads and reports an impossible visible set',async t=>{
  const {server,open}=await fixture(t);
  const cap=200000;
  server.pages.set('tight',webPage(buildRoute(s=>s.replace('geometryBytes:325000','geometryBytes:'+cap))));
  const p=await open('tight');
  const first=await sample(p);
  const denied=await sample(p,1);
  assert.deepEqual(denied.status,[2,-2,0]);
  assert.equal(denied.gpu.denied,1);
  assert.equal(denied.detail.requested,first.detail.requested,'refuse before transfer or decompression');
  assert.equal(denied.gpu.active,first.gpu.active);
  assert.equal(denied.gpu.uploaded,first.gpu.uploaded);
  assert.ok(denied.gpu.capacity<=cap);
  assert.deepEqual((await sample(p,1)).previous,[2,-2,0]);
  await healthy(p);
  await assert.rejects(sample(p,10),/Visible geometry requires \d+ bytes, GPU geometry limit/);
  t.diagnostic(JSON.stringify({denied}));
});
