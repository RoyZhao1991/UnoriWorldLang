import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {launch,diff} from './browser.mjs';
import {ROOT} from './util.mjs';
import {serve} from '../wl.mjs';

// Load the real module graph from wl run. A portable single page can work
// while a missing module route would break the development server.
test('07.03 live WL mirror combines a full mesh, mipmapped paint, controls and checkpoint recovery',async t=>{
  const host=await serve(join(ROOT,'examples/filament/main.wl'));
  t.after(()=>host.stop());
  const b=await launch({width:640,height:360,developer:false});
  t.after(()=>b.close());
  const p=await b.page(host.url+'?manual=1&size=640x360&quality=native');
  await p.ready(45000);await p.settle();
  const step=async n=>{await p.ev('wl.step('+n+')');return p.pixels(0)};
  const press=async key=>{await p.key(key,true);await p.key(key,false);};
  await press('Space');await press('KeyR');
  const start=await step(1);
  assert.equal(diff(start,await step(3)).max,0);
  const inspect=()=>p.ev('({triangles:wl.world.cinema.stats.rayTriangles,uploads:wl.textures.stats.Code.uploads,scale:wl.textures.stats.Code.scale,errors:wl.renderer.errors})');
  const check=async(uploads,scale)=>assert.deepEqual(await inspect(),{triangles:10756,uploads,scale,errors:[]});
  await check(1,1);
  await p.ev('wl.world.snapshot().then(x=>{window.before=x})');
  await press('Digit2');const color=diff(start,await step(1));
  await check(1,1);
  await p.mouse('mousePressed',410,130,{button:'left',buttons:1,clickCount:1});
  await p.mouse('mouseMoved',506,160,{button:'left',buttons:1});
  await p.mouse('mouseReleased',506,160,{button:'left',buttons:0,clickCount:1});
  const rotated=await step(2);
  // Turning the mesh moves its conservative bounds across the frustum.
  // The projected paint target grows to 4x. It must rebind once at each
  // density change, never on a plain material or temporal update.
  await check(2,4);
  await press('Space');
  const motion=diff(rotated,await step(40));
  await check(2,4);
  await p.ev('wl.world.restore(window.before)');
  const recovered=await p.pixels(0);
  t.diagnostic(JSON.stringify({color,motion,recovery:diff(start,recovered)}));
  assert.ok(color.pctOver16>3&&motion.pctOver16>3&&diff(start,rotated).pctOver16>10);
  assert.equal(diff(start,recovered).max,0);
  await check(3,1);
  assert.deepEqual(p.errors(),[]);
});
