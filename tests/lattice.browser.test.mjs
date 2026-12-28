import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {png} from '../src/image.mjs';
import {diff,stats} from './browser.mjs';
import {harness} from './compute-harness.mjs';
import {linearFrame} from './ray-linear.mjs';

const file=new URL('../examples/lattice/main.wl',import.meta.url);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const press=async(p,key)=>{await p.key(key,true);await p.key(key,false);};
const settle=p=>p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
const size=[0,0,320,180];
const controls=['KeyC','KeyG','KeyL','KeyP','KeyF'];

// At rest the wings and the projected pattern are spatially separate.
// In either region a hole must recover the no-glass image. A partly
// covered pixel mixes that image with the solid pane in *linear* RGB,
// with a common quarter-step weight for all three channels.
function transmission(open,solid,clear,rect){
  const [x0,y0,x1,y1]=rect;
  const bins=[0,0,0,0,0];
  let count=0,total=0,max=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const offset=(320*y+x)*3;
    let norm=0,projection=0;
    for(let k=offset;k<offset+3;k++){
      const delta=clear[k]-solid[k];
      norm+=delta*delta;
      projection+=(open[k]-solid[k])*delta;
    }
    if(norm<0.05**2)continue;
    const n=Math.min(4,Math.max(0,Math.round(projection*4/norm)));
    bins[n]++;count++;
    for(let k=offset;k<offset+3;k++){
      const error=Math.abs(open[k]-solid[k]-(clear[k]-solid[k])*n/4);
      total+=error;max=Math.max(max,error);
    }
  }
  return {rect,bins,count,mean:total/(count*3),max};
}
function difference(a,b,[x0,y0,x1,y1]){
  let changed=0,max=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const i=3*(320*y+x);
    const delta=Math.max(...[0,1,2].map(k=>Math.abs(a[i+k]-b[i+k])));
    if(delta>.01)changed++;
    max=Math.max(max,delta);
  }
  return {changed,max};
}

test('Afterimage resolves perforations on mirror and light paths and replays each wing pose',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    const step=n=>p.ev('wl.step('+n+')');
    const key=async code=>{await press(p,code);await step(1);};
    const hash=async()=>digest(await p.pixels());
    const start=async()=>{
      await press(p,'KeyR');await key('Space');await key('KeyH');
      assert.equal(await p.ev('wl.state("main.frame")'),0);
      return hash();
    };
    const initial=await start();
    const frame=()=>linearFrame(p,size);
    const open=await frame();
    await step(7);
    assert.equal(await hash(),initial);
    const images={};
    for(const code of controls){
      await key(code);
      images[code]=await frame();
      assert.notEqual(digest(images[code].rgba),initial);
      await key(code);
      assert.equal(await hash(),initial);
    }
    const wing=[39,15,205,162],wall=[209,65,303,151];
    const {KeyC:solid,KeyG:clear,KeyL:night,KeyF:matte}=images;
    await key('KeyL');await key('KeyC');
    const nightSolid=await frame();
    const report={
      initial,
      wing:transmission(open.hdr,solid.hdr,clear.hdr,wing),
      wall:transmission(open.hdr,solid.hdr,clear.hdr,wall),
      unlitWall:difference(night.hdr,nightSolid.hdr,wall),
      unlitWing:difference(night.hdr,nightSolid.hdr,wing),
      glint:difference(open.hdr,matte.hdr,wing),
      changes:controls.map(code=>({code,...diff(images[code].rgba,open.rgba)}))
    };
    t.diagnostic(JSON.stringify(report));
    for(const r of [report.wing,report.wall]){
      assert.ok(r.count>1000&&r.bins[0]>750&&r.bins[4]>100);
      assert.ok(r.bins.slice(1,4).every(n=>n>=5));
      assert.ok(r.max<.003&&r.mean<.0001);
    }
    assert.equal(report.unlitWall.max,0);
    assert.ok(report.unlitWing.changed>500&&report.glint.changed>20);
    assert.equal(await start(),initial);
    // With the mirror disabled no animated geometry lies in the frustum.
    await p.ev('wl.world.cinema.set({reflection:0});true');
    const black=stats(await p.pixels());
    assert.ok(black.mean<1&&black.std<1);
    await p.ev('wl.world.cinema.set({reflection:1});true');
    assert.equal(await hash(),initial);
    await p.mouse('mouseWheel',160,90,{deltaX:0,deltaY:180});
    await settle(p);await step(1);
    const wheel=await hash();
    assert.notEqual(wheel,initial);
    for(const [kind,x,y] of [['mousePressed',120,85],['mouseMoved',143,61],['mouseReleased',143,61]]){
      await p.mouse(kind,x,y,{button:'left',buttons:kind==='mouseReleased'?0:1});
      await settle(p);await step(1);
    }
    const turn=await hash();
    assert.notEqual(turn,wheel);
    const play=async()=>{
      assert.equal(await start(),initial);
      await key('Space');await step(33);
      const first=await hash();
      await step(67);
      return [first,await hash()];
    };
    const poses=await play();
    assert.equal(new Set([initial,...poses]).size,3);
    assert.deepEqual(await play(),poses);
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors,wl.lost]'),[null,[],0]);
    t.diagnostic(JSON.stringify({black,wheel,turn,poses}));
  });
});

test('Afterimage local release reverses the pane, lighting and palette controls at frame zero',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    assert.ok(await p.ev("location.protocol==='file:'&&!wl.prog&&!wl.step"));
    const shot=async code=>{
      if(code)await press(p,code);
      await settle(p);
      return digest(png(await p.shot()).rgba);
    };
    await p.ev('wl.world.pause()');
    await press(p,'KeyR');await press(p,'Space');
    await p.ev('wl.world.resume()');
    const initial=await shot('KeyH');
    assert.equal(await shot(),initial);
    const hashes=[initial];
    for(const code of controls){
      hashes.push(await shot(code));
      assert.equal(await shot(code),initial);
    }
    assert.equal(new Set(hashes).size,hashes.length);
    const resumed=await shot('Space');
    assert.notEqual(resumed,initial);
    assert.ok(await p.ev("document.getElementById('trap').hidden"));
    t.diagnostic(JSON.stringify({hashes,resumed}));
  },true);
});
