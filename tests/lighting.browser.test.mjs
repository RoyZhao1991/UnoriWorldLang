import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,diff,stats} from './browser.mjs';
import {mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';

const scene=`use s from "std/stock"
input angle:f32=24deg
input blur:f32=0.0
input focus:f32=14.0
input axis:vec3=vec3(0.0,0.0,-1.0)
material Mat {surface(f){
 let stripe=if fract(f.world.x*14.0)<0.5{0.12}else{1.0}
 return Surface{albedo:vec3(stripe),normal:f.normal,rough:0.9}
}}
world {place s.Panel with Mat at Transform{scale:vec3(6.0,6.0,1.0)}}
on view(_a) {
 camera {eye:vec3(0.0,0.0,3.0),look:vec3(0.0),fov:60deg}
 sun {dir:vec3(0.0,1.0,0.0),color:vec3(0.0),ambient:0.0}
 light {at:vec3(0.0,0.0,2.0),color:vec3(3.5),radius:6.0,axis:axis,cone:angle}
 grade {exposure:1.0,focus:focus,blur:blur,bloom:0.0}
}`;
const build=code=>compile(mem,{...src(code),portable:true});

test('static zero cone and blur omit optional bindings and shaders, invalid spot axis is diagnosed',()=>{
  const c=build(scene.replace('cone:angle','cone:0.0').replace('blur:blur','blur:0.0'));
  assert.ok(!c.meta.layout.cones&&!c.meta.dof);
  assert.doesNotMatch(c.wgsl,/cone_gain/);
  const p=instantiate(build(scene.replace('axis:axis','axis:vec3(0.0)')));
  p.init();
  assert.throws(()=>p.view(),/spotlight needs/);
});

test('spot follows its aim while camera focus resolves the same striped surface',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-cone-')), file=join(dir,'spot.html');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const c=build(scene);
  assert.match(c.wgsl,/cone_gain/);
  assert.ok(c.meta.layout.cones&&c.meta.dof);
  writeFileSync(file,webPage(c));
  const browser=await launch({width:320,height:320,developer:false});
  t.after(()=>browser.close());
  const p=await browser.page(pathToFileURL(file).href+'?manual=1&size=320x320');
  await p.ready();
  await p.settle();
  const shot=async changes=>{
    await p.ev('wl.io.write('+JSON.stringify(changes)+');wl.step(1)');
    return p.pixels();
  };
  const spot=await shot({angle:.4}),turned=await shot({axis:[.65,0,-1]});
  const wide=await shot({angle:0}),out=await shot({blur:12}),sharp=await shot({focus:3});
  assert.ok(stats(spot).mean<stats(wide).mean*.55);
  assert.ok(diff(turned,spot).pctOver16>10);
  assert.ok(stats(out).std<stats(wide).std*.7);
  assert.ok(diff(sharp,wide).meanAbs<.1);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
});
