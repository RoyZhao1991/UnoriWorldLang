import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {png} from '../src/image.mjs';
import {diff} from './browser.mjs';
import {harness} from './compute-harness.mjs';
import {linearFrame} from './ray-linear.mjs';

const file=new URL('../examples/breakwater/main.wl',import.meta.url);
const digest=b=>createHash('sha256').update(b).digest('hex');
const press=async(p,k)=>{await p.key(k,true);await p.key(k,false);};
const settle=p=>p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
const keys=['KeyL','KeyF','KeyB','KeyW'];
const whole=[0,0,320,180];
async function paused(p){
  await press(p,'KeyR');await press(p,'Space');await p.ev('wl.step(1)');
  await press(p,'KeyH');await p.ev('wl.step(1)');
  assert.equal(await p.ev('wl.state("main.frame")'),0);
}

function changed(a,b,[x0,y0,x1,y1]){
  let count=0,max=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const i=(y*320+x)*3;
    const e=Math.max(...[0,1,2].map(k=>Math.abs(a[i+k]-b[i+k])));
    if(e>.015)count++;
    max=Math.max(max,e);
  }
  return {count,max};
}
// Project the sun into the unfolded horizontal sea. The tallest glints
// should form a broken band below the disk. Work before tone mapping.
function glints(lit,unlit){
  const focus=90/Math.tan(.70/2);
  const column=160+focus*.256*Math.hypot(1,.096)/(1+.096*.061);
  let strong=0,near=0,totalX=0,peak=0;
  for(let y=76;y<174;y++)for(let x=0;x<320;x++){
    const k=(y*320+x)*3;
    const delta=lit[k]-unlit[k];
    if(delta<1.5)continue;
    strong++;totalX+=x+.5;
    if(Math.abs(x+.5-column)<25)near++;
    peak=Math.max(peak,delta);
  }
  return {column,strong,near,mean:totalX/strong,peak};
}

test('Headland reflects an animated sea with sun glitter, foam, beacon and interactive ripples',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    const step=n=>p.ev('wl.step('+n+')');
    const key=async code=>{await press(p,code);await step(1);};
    const hash=async()=>digest(await p.pixels());
    const frame=()=>linearFrame(p,whole);
    await paused(p);
    const a=await frame(),initial=digest(a.rgba);
    await step(11);
    assert.equal(await hash(),initial);
    const images={};
    for(const code of keys){
      await key(code);
      images[code]=await frame();
      assert.notEqual(digest(images[code].rgba),initial);
      await key(code);
      assert.equal(await hash(),initial);
    }
    const {KeyL:dark,KeyF:clear,KeyB:off,KeyW:calm}=images;
    const sea=[10,96,310,171],sky=[131,5,310,65];
    const report={
      initial,faces:await p.ev('wl.world.cinema.stats.rayTriangles'),
      solar:glints(a.hdr,dark.hdr),
      foam:changed(a.hdr,clear.hdr,sea),
      sky:changed(a.hdr,clear.hdr,sky),
      wind:changed(a.hdr,calm.hdr,sea),
      lighthouse:changed(a.hdr,off.hdr,[67,17,111,53]),
      changes:keys.map(code=>({code,...diff(a.rgba,images[code].rgba)}))
    };
    t.diagnostic(JSON.stringify(report));
    const g=report.solar;
    assert.ok(g.strong>80&&g.near/g.strong>.70&&Math.abs(g.mean-g.column)<12&&g.peak>5);
    assert.ok(report.faces>9000&&report.foam.count>500&&report.wind.count>5000&&report.lighthouse.count>30);
    assert.equal(report.sky.max,0);
    // Disabling the only visible mirror hides all physical water changes.
    await p.ev('wl.world.cinema.set({reflection:0});true');
    const noMirror=await hash();
    assert.notEqual(noMirror,initial);
    await key('KeyF');
    assert.equal(await hash(),noMirror);
    await key('KeyF');
    await p.ev('wl.world.cinema.set({reflection:1});true');
    assert.equal(await hash(),initial);
    const wake=async()=>{
      for(const [kind,x,y] of [['mousePressed',160,130],['mouseMoved',190,135],['mouseReleased',190,135]]){
        await p.mouse(kind,x,y,{button:'left',buttons:kind==='mouseReleased'?0:1});
        await settle(p);await step(1);
      }
      assert.equal(await p.ev('wl.state("main.strikes")'),2);
      return frame();
    };
    const impact=await wake(),splash=digest(impact.rgba);
    const local=changed(a.hdr,impact.hdr,[123,107,222,165]);
    assert.ok(local.count>50);
    assert.equal(changed(a.hdr,impact.hdr,sky).max,0);
    await key('KeyC');
    assert.equal(await hash(),initial);
    await p.mouse('mouseWheel',160,130,{deltaX:0,deltaY:144});
    await settle(p);await step(1);
    const wheel=await hash();
    assert.notEqual(wheel,initial);
    const play=async()=>{
      await paused(p);
      assert.equal(await hash(),initial);
      assert.equal(digest((await wake()).rgba),splash);
      await key('Space');await step(23);
      const crest=await hash();
      await step(67);
      return [crest,await hash()];
    };
    const poses=await play();
    assert.equal(new Set([initial,splash,...poses]).size,4);
    assert.deepEqual(await play(),poses);
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors,wl.lost]'),[null,[],0]);
    t.diagnostic(JSON.stringify({local,noMirror,splash,wheel,poses}));
  });
});

test('Headland deep reflection blocks the same submerged target that an empty basin reveals',async t=>{
  const run=await harness(t);
  // Test-only WL marker below every wave trough. Keep it present and
  // change only its spectrum so the triangle order stays unchanged.
  const placement='place Sea with Water at translate(vec3(0.0))';
  const source=readFileSync(file,'utf8').replace(placement,'').replace('on view(_a){',`
    state covered:bool=true
    state blue:bool=false
    on key "KeyD" down {covered=!covered}
    on key "KeyP" down {blue=!blue}
    on view(_a){
      if covered {draw Sea with Water at translate(vec3(0.0))}
      let marker=if blue {vec3(0.0,0.0,2.0)} else {vec3(2.0,0.0,0.0)}
      draw s.Panel with s.Lamp at transform(vec3(0.0,-1.4,52.25),
        quat(-0.70710678,0.0,0.0,0.70710678),vec3(200.0,100.0,1.0)) tint vec4(marker,1.0)
    `);
  await run({source},async p=>{
    await paused(p);
    const rect=[30,114,290,166];
    const capture=async key=>{
      if(key){await press(p,key);await p.ev('wl.step(1)');}
      return (await linearFrame(p,rect)).hdr;
    };
    const wet=await capture(),blue=await capture('KeyP');
    assert.deepEqual(blue,wet);
    const bottom=await capture('KeyD'),red=await capture('KeyP');
    for(let i=0;i<red.length;i+=3){
      assert.ok(bottom[i+2]>1.95&&red[i]>1.95&&bottom[i]<.01&&red[i+2]<.01);
    }
    assert.deepEqual(await capture('KeyD'),wet);
    t.diagnostic(JSON.stringify({samples:red.length/3,wet:digest(JSON.stringify(wet)),bottom:digest(JSON.stringify(bottom))}));
  });
});

test('Headland local release restores all switches at frame zero and resumes motion',async t=>{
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
    for(const code of keys){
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
