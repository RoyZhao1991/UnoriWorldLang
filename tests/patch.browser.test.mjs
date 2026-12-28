import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,diff,stats} from './browser.mjs';
import {ROOT,build} from './util.mjs';
import {compile,flatEye} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

for(const flat of [false,true])test('offline patches on WebGPU, cached levels, folds, reflection, input and device recovery'+(flat?' (flat eye)':''),async t=>{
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

  const q=await open('雨',compile(resolve(ROOT,'examples/courtyard/main.wl'),{portable:true,[flatEye]:flat}));
  const key=async k=>{await q.key(k,true);await q.key(k,false);await q.ev('wl.step(1);wl.frame(0)')};
  await q.ev('wl.step(60)');await key('Space');
  // Warm the reflection pipelines on a fixed schedule. A readback can
  // differ even in a paused scene. Report it without a tolerance or retry.
  await q.settle();await key('KeyM');await q.settle();await key('KeyM');
  await q.ev('wl.renderer.device.queue.onSubmittedWorkDone()');
  await b.wait(220);
  await q.settle();
  const same=async (before,stage)=>{
    const after=await q.pixels();
    assert.equal(after.length,before.length);
    if(before.equals(after))return;
    const i=before.findIndex((v,i)=>v!==after[i]);
    assert.fail(stage+' at ('+((i>>2)%1280)+','+Math.floor(i/5120)+') '+
      'RGBA'[i%4]+' '+before[i]+' -> '+after[i]+', max RGB difference '+diff(before,after).max);
  };
  const lit=await q.pixels();
  await same(lit,'paused');
  await key('KeyG');
  assert.equal(await q.ev('wl.state("main.guides")'),1);
  await same(lit,'guides');
  await key('KeyM');
  assert.equal(await q.ev('wl.stats().views[4].triangles'),0);
  assert.ok(diff(lit,await q.pixels()).pctOver16>2);
  await key('KeyM');await q.settle();
  await same(lit,'reflection restored');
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
  await q.settle();await same(moved,'device recovered');
  await key('KeyR');
  assert.equal(await q.ev('wl.state("main.slide")'),0);
  assert.equal(await q.ev('wl.state("main.guides")'),0);
  assert.deepEqual([...q.errors(),...await q.ev('wl.renderer.errors')],[]);
});

test('crossing each parametric level keeps normals and UV detail continuous on screen',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-crossing-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({developer:false});
  t.after(()=>b.close());
  const file=join(dir,'crossing.html');
  writeFileSync(file,webPage(build(`
    patch Sheet(u,v){return vec3(2.0*u-1.0,1.64*v-0.82,0.2*sin(5.0*u)*cos(8.0*v)+0.045*sin(9.0*u+5.0*v))}
    material Dye display {
      surface(f){return Surface{albedo:vec3(0.48)+0.4*f.normal+vec3(0.11*cos(f.uv.x*49.0),0.08*sin(f.uv.y*20.0),0.0),normal:f.normal}}
    }
    world{place Sheet with Dye at translate(vec3(0.0))}
    on view(_t){camera{eye:vec3(0.21,0.04,3.15),look:vec3(0.0)}}
  `)));
  const page=await b.page(pathToFileURL(file).href+'?manual=1&size=1024x720');
  await page.ready(30000);
  const errors=await page.ev(`(async()=>{
    const {meta,i32,X}=wl.prog, grids=meta.meshes[0].grids;
    function select(px){
      wl.opts({lod:1,px,cull:0});
      X.view(0,1024,720);
      return grids.findIndex((_,i)=>i32[(meta.layout.count.addr>>2)+i]>0);
    }
    const results=[];
    for(let k=1;k<grids.length;k++){
      let lo=0,hi=1e4;
      for(let step=0;step<48;step++){
        const mid=(lo+hi)/2;
        if(select(mid)<k)lo=mid;else hi=mid;
      }
      const prev=select(lo),a=await wl.renderer.readback(0);
      const next=select(hi),b=await wl.renderer.readback(0);
      let sum=0;
      for(let j=0;j<a.length;j++)sum+=Math.abs(a[j]-b[j]);
      results.push({prev,next,mae:sum/a.length});
    }
    return results;
  })()`,30000);
  assert.ok(errors.length>=3);
  for(const [i,row] of errors.entries()){
    assert.equal(row.prev,i);
    assert.equal(row.next,i+1);
    assert.ok(row.mae<0.01,JSON.stringify(row));
  }
  assert.deepEqual([...page.errors(),...await page.ev('wl.renderer.errors')],[]);
});
