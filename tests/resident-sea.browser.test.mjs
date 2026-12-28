import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {launch} from './browser.mjs';
import {frame} from './grazing-replay.mjs';
import {ROOT,overlay} from './util.mjs';
import {webPage} from '../src/web.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {routeServer} from './resident-wl-fixture.mjs';
import {press} from './resident-rays.mjs';

const path=join(ROOT,'examples/breakwater-intent/main.wl');
const add=`state want:bool=true
state status:i32=0
reside Sea when want -> status
on key "Digit1" down {want=!want}
`;
function variant(s){return s.replace('mesh Sea {',add+'mesh Sea {');}

test('07.03 a four-region displaced deep sea returns intact after an incomplete load, cancellation and failure',async t=>{
  const c=compile(path,{portable:true,verify:validate,readFile:overlay({[path]:variant})});
  assert.ok(c.proof.ok&&c.meta.rayDeform&&c.meta.rayDeep);
  const ids=c.meta.residency[0].ids;
  assert.equal(ids.length,4);
  assert.deepEqual(c.meta.rayResidency,ids);
  const server=await routeServer(c);
  t.after(()=>server.close());
  server.pages.set('fixed',webPage(compile(path,{portable:true,verify:validate})));
  const b=await launch({width:640,height:360,developer:false});
  t.after(()=>b.close());
  const ref=await server.open(b,'fixed');
  server.held.add(3);
  const p=await server.open(b);
  assert.ok(await p.until('wl.prog.sections.detail.stats.ready===3',20000));
  const history=[];
  const inspect=async(code,ready)=>{
    const s=await p.ev(`(()=>{
      wl.frame(0);
      const c=wl.world.cinema.stats,g=wl.prog.sections.detail.stats;
      return {code:wl.state('main.status'),ready:g.ready,pending:g.pending,evicted:g.evicted,
        faces:c.rayTriangles,frame:wl.state('main.frame'),builds:c.rayBuilds,partitions:c.rayPartitions};
    })()`);
    assert.equal(s.code,code);assert.equal(s.ready,ready);
    // All regions are behind the camera. Only a complete prefetch may
    // pin their fine data, even if three individual replies have arrived.
    assert.equal(s.faces,code===2?12906:3678);
    history.push(s);return s;
  };
  const compare=async()=>{
    const capture='('+frame+')(0,640)';
    const a=await p.ev(capture),r=await ref.ev(capture);
    for(const k of ['faces','ticks','hdr','rgba'])assert.equal(a[k],r[k],k);
    // The lit beacon contributes one panel with two triangles.
    assert.equal(a.faces,await p.ev("wl.state('main.lightOn')")?12906:12904);
    return a;
  };
  assert.equal((await inspect(1,3)).pending,1);
  await p.ev('wl.renderer.readback(0).then(data=>{window.partial=data})');
  await press(p,'Space','Digit1');await press(ref,'Space');
  assert.equal((await inspect(0,0)).evicted,3);
  server.unblock();
  const coarse=await p.ev('('+frame+')(0,640)');
  assert.ok(await p.ev('capture.rgba.every((v,i)=>partial[i]===v)'));
  server.bad.add(2);
  const request=async()=>{
    await press(p,'Digit1');await ref.ev('wl.step(1)');
    await p.ev('wl.frame(0);wl.prog.sections.detail.request(true)');
  };
  await request();await inspect(-1,3);
  const failed=await p.ev('('+frame+')(0,640)');
  assert.equal(failed.hdr,coarse.hdr);assert.equal(failed.rgba,coarse.rgba);
  await request();await inspect(0,0);server.bad.clear();
  await request();await inspect(2,4);
  const full=await compare();
  assert.notEqual(full.rgba,coarse.rgba);assert.notEqual(full.hdr,coarse.hdr);
  await request();await inspect(0,0);
  const back=await p.ev('('+frame+')(0,640)');
  assert.equal(back.hdr,coarse.hdr);assert.equal(back.rgba,coarse.rgba);
  await request();await inspect(2,4);
  assert.equal((await compare()).hdr,full.hdr);
  const replay=[];
  for(const key of ['Space','KeyL','KeyW','KeyB','KeyF']){
    for(const page of [p,ref])await press(page,key);
    replay.push(await compare());
  }
  assert.equal(new Set(replay.map(x=>x.hdr)).size,5);
  for(const page of [p,ref])assert.deepEqual([...page.errors(),...await page.ev('wl.renderer.errors')],[]);
  t.diagnostic(JSON.stringify({history,coarse,full,replay}));
});
