import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,diff,stats} from './browser.mjs';
import {ROOT,build} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

test('offline patches on WebGPU, cached levels, folds, reflection, input and device recovery',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-geometry-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({developer:false});
  t.after(()=>b.close());
  const open=async(name,c)=>{
    const file=join(dir,name+'.html');
    writeFileSync(file,webPage(c));
    const p=await b.page(pathToFileURL(file).href+'?manual=1&size=1280x720');
    await p.ready(45000);
    return p;
  };
  const simple=build(`use f from "std/profile"
    patch S(u,v) spans(10,1) {let q=f.star(u,5,0.48); return vec3(q.x,2.0*v-1.0,q.y)}
    patch P(u,v) {return f.lathe(u,v-0.5,0.6)}
    material A {surface(p){return Surface{albedo:vec3(0.7),normal:p.normal}}}
    world {place S with A at translate(vec3(-1.0,0.0,0.0))
           place P with A at translate(vec3(1.0,0.0,0.0))}
    `);
  const p=await open('folds',simple);
  const cache=()=>p.ev('wl.renderer.patches');
  const initial=await cache();
  assert.ok(initial.generated>=2);
  assert.ok(stats(await p.pixels()).std>5);
  assert.equal((await cache()).generated,initial.generated);
  await p.ev('wl.opts({lod:0})');await p.pixels();
  assert.ok((await cache()).generated>initial.generated);
  assert.equal((await cache()).triangles,20+256);
  await p.ev('wl.opts({lod:1})');await p.pixels();
  assert.equal((await cache()).triangles,initial.triangles);
  assert.deepEqual([...p.errors(),...await p.ev('wl.renderer.errors')],[]);
  await p.close();

  const q=await open('雨',compile(resolve(ROOT,'examples/courtyard/main.wl'),{portable:true}));
  const key=async k=>{await q.key(k,true);await q.key(k,false);await q.ev('wl.step(1);wl.frame(0)')};
  await q.ev('wl.step(60)');await key('Space');
  await q.settle();
  const lit=await q.pixels();
  await key('KeyG');
  assert.equal(await q.ev('wl.state("main.guides")'),1);
  assert.equal(diff(lit,await q.pixels()).max,0);
  await key('KeyM');
  assert.equal(await q.ev('wl.stats().views[4].triangles'),0);
  assert.ok(diff(lit,await q.pixels()).pctOver16>2);
  await key('KeyM');await q.settle();
  assert.equal(diff(lit,await q.pixels()).max,0);
  await key('KeyL');assert.ok(diff(lit,await q.pixels()).pctOver16>2);
  await key('KeyL');
  await q.mouse('mousePressed',500,300,{button:'left',buttons:1});
  await q.mouse('mouseMoved',800,490,{button:'left',buttons:1});
  await q.mouse('mouseReleased',800,490,{button:'left'});
  await q.ev('wl.step(2)');
  assert.notEqual(await q.ev('wl.state("main.slide")'),0);
  await q.settle();
  const moved=await q.pixels(), h=await q.ev('wl.hash()');
  assert.ok(diff(lit,moved).pctOver16>10);
  await q.ev('wl.renderer.device.destroy()');
  for(let i=0;i<180 && !(await q.ev('wl.recovered'));i++) await b.wait(100);
  assert.equal(await q.ev('wl.recovered'),1);
  assert.equal(await q.ev('wl.hash()'),h);
  await q.settle();assert.equal(diff(moved,await q.pixels()).max,0);
  await key('KeyR');
  assert.equal(await q.ev('wl.state("main.slide")'),0);
  assert.equal(await q.ev('wl.state("main.guides")'),0);
  assert.deepEqual([...q.errors(),...await q.ev('wl.renderer.errors')],[]);
});
