import assert from 'node:assert/strict';
import test from 'node:test';
import {launch} from './browser.mjs';
import {frame} from './grazing-replay.mjs';
import {build,both,cached,unowned,press,state,triangles} from './resident-rays.mjs';
import {routeServer} from './resident-wl-fixture.mjs';
import {projectBadges} from './resident-projection.mjs';
import {webPage} from '../src/web.mjs';

const raw=build(undefined,{portable:false});
async function setup(t,edit){
  const program=build(edit),server=await routeServer(program);
  t.after(()=>server.close());
  const b=await launch({width:640,height:360,developer:false});
  t.after(()=>b.close());
  const opened=[];
  t.after(async()=>{for(const p of opened){
    assert.deepEqual(p.errors(),[]);
  }});
  return {server,open:async key=>{
    const p=await server.open(b,key);
    opened.push(p);return p;
  }};
}
async function grab(p){
  const {hdr,rgba,faces,ticks,state}=await p.ev('('+frame+')(0,640)');
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  return {hdr,rgba,faces,ticks,state};
}
function same(a,b){
  for(const k of ['hdr','rgba','faces'])assert.equal(a[k],b[k],k);
}
function check(s,levels,status){
  assert.deepEqual(s.counts,[0,0]);
  assert.deepEqual(s.status,status);
  assert.equal(s.triangles,triangles(levels));
}
// The independent projection is calculated from raw vertices. Use the
// red channel of automatic material A and blue of explicit radiance B.
async function projection(p,levels){
  const expected=projectBadges(raw,levels);
  const {bits,rgb}=await p.ev(`(()=>{
    const {hdr}=capture,raw=new Float16Array(hdr.buffer,hdr.byteOffset,hdr.length/2);
    const rgb=[179,461].map(x=>Array.from(raw.slice(4*(640*180+x),4*(640*180+x)+3)));
    const bytes=new Uint8Array(640*360/4);
    for(let i=0;i<640*360;i++){
      const hit=raw[4*i]>.1?1:raw[4*i+2]>.5?2:0;
      bytes[i>>2]|=hit<<(2*(i&3));
    }
    let bits='';
    for(let i=0;i<bytes.length;i+=16384)bits+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return {bits:btoa(bits),rgb};
  })()`);
  const mask=Buffer.from(bits,'base64'),miss=[0,0],covered=[0,0];
  for(let i=0;i<640*360;i++)for(let j=0;j<2;j++){
    const hit=+(((mask[i>>2]>>(2*(i&3)))&3)===j+1);
    covered[j]+=hit;miss[j]+=+(expected[j][i]!==hit);
  }
  const result={levels,miss,covered,rgb};
  for(const [i,col] of [[.96,.2,.05],[.04,.66,.95]].entries())
    for(let k=0;k<3;k++)assert.ok(Math.abs(rgb[i][k]-col[k])<.002,JSON.stringify(result));
  assert.ok(miss.every(n=>n===0),JSON.stringify(result));
  return result;
}

test('07.03 optional secondary geometry follows actual page arrival, failure, retry, release and cancellation',async t=>{
  const {open,server}=await setup(t);
  server.held.add(0);
  const p=await open();
  const pending=await state(p,false);
  check(pending,[1,1],[1,0]);assert.equal(pending.detail.pending,1);
  // Never settle the held request via wl.pixels().
  await p.ev('wl.renderer.readback(0).then(data=>{window.coarse=data})');
  await press(p,'Digit1');
  const dropped=await state(p);
  check(dropped,[1,1],[0,0]);assert.equal(dropped.detail.pending,0);
  assert.equal(dropped.builds,pending.builds);
  server.unblock();
  const empty=await grab(p);
  assert.ok(await p.ev('capture.rgba.every((v,i)=>coarse[i]===v)'));
  const masks=[await projection(p,[1,1])];
  server.bad.add(0);
  await press(p,'Digit1');
  const failed=await state(p);check(failed,[1,1],[-1,0]);
  assert.equal(failed.builds,dropped.builds);assert.equal(failed.detail.failed,1);
  same(empty,await grab(p));
  await press(p,'Digit1');check(await state(p),[1,1],[0,0]);server.bad.clear();
  await press(p,'Digit1');const first=await state(p);check(first,[0,1],[2,0]);
  const initial=await grab(p);masks.push(await projection(p,[0,1]));
  await p.ev('wl.world.snapshot().then(v=>{window.save=v})');
  server.held.add(1);
  await press(p,'Digit2');const late=await state(p,false);
  check(late,[0,1],[2,1]);assert.equal(late.builds,first.builds);
  server.unblock();
  const detailed=await state(p);check(detailed,[0,0],[2,2]);
  assert.equal(detailed.builds,first.builds+1);
  const full=await grab(p);masks.push(await projection(p,[0,0]));
  await press(p,'Digit1');const second=await state(p);check(second,[1,0],[0,2]);
  assert.ok(second.gpu.active<detailed.gpu.active&&second.detail.evicted===1);
  const right=await grab(p);masks.push(await projection(p,[1,0]));
  for(const k of ['hdr','rgba'])assert.equal(new Set([empty,initial,full,right].map(s=>s[k])).size,4);
  await p.ev('wl.world.restore(window.save);true');
  const restored=await state(p);check(restored,[0,1],[2,0]);same(initial,await grab(p));
  assert.equal(restored.detail.evicted,2);
  assert.equal(restored.detail.ready,1);
  assert.equal(restored.detail.requested,5);
  server.pages.set('pinned',webPage(build(unowned)));
  const pinned=await open('pinned');await pinned.settle();
  same(full,await grab(pinned));
  t.diagnostic(JSON.stringify({masks,empty,initial,full,right,restored,requests:server.requests}));
});

test('07.03 cached hits, HTTP, embedded pages and uncompressed geometry agree through edits and prefetch',async t=>{
  const {open,server}=await setup(t,cached);
  server.pages.set('local',webPage(raw));
  const pages=[await open(),await open('offline'),await open('local')],history=[];
  for(const p of pages)await p.settle();
  for(const [keys,levels,status] of [
    [[],[0,1],[2,0]],[['Digit2'],[0,0],[2,2]],[['Digit1'],[1,0],[0,2]],
    [['Digit1','Digit2'],[0,1],[2,0]],[['KeyC'],[0,1],[2,0]],[['Space'],[0,1],[2,0]],
    [['ArrowUp'],[0,1],[2,0]],[['KeyA'],[2,1],[2,0]],[['Digit1'],[2,1],[0,0]],
    [['Digit1'],[2,1],[2,0]],[['KeyA'],[0,1],[2,0]],[['KeyB'],[0,2],[2,0]],
    [['KeyR'],[0,1],[2,0]]]){
    let expected;
    for(const p of pages){
      // Seed the first-hit cache before each change; a snapshot can reset it.
      await p.ev('wl.pixels().then(()=>true)');
      const before=await state(p);
      await press(p,...keys);
      const after=await state(p);check(after,levels,status);
      if(levels[0]===2&&keys.includes('Digit1'))assert.equal(after.builds,before.builds);
      const shot=await grab(p);
      expected??=shot;assert.deepEqual(shot,expected);
    }
    history.push({keys,...expected});
  }
  // The simultaneous toggle, reset, and unhiding A each return to a
  // previous image. Two requests while A is hidden change no pixels.
  const groups=[0,1,2,0,3,4,5,6,6,6,5,7,0];
  for(const k of ['hdr','rgba']){
    const seen=new Map();
    assert.deepEqual(history.map(s=>{
      if(!seen.has(s[k]))seen.set(s[k],seen.size);
      return seen.get(s[k]);
    }),groups);
  }
  t.diagnostic(JSON.stringify({history}));
});

test('07.03 the geometry budget rejects optional detail before transmission and retains both coarse silhouettes',async t=>{
  const {open,server}=await setup(t,s=>both(s).replace('adaptive:false','adaptive:false,geometryBytes:4096'));
  const p=await open(),s=await state(p);
  check(s,[1,1],[-2,-2]);
  assert.deepEqual(server.requests,[]);
  assert.equal(s.detail.requested,0);assert.equal(s.gpu.denied,2);
  await grab(p);await projection(p,[1,1]);
});
