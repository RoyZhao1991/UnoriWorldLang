import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,diff} from './browser.mjs';
import {build,ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

async function harness(t){
  const dir=mkdtempSync(join(tmpdir(),'wl-cinema-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:384,height:216,developer:false});t.after(()=>b.close());
  let i=0;
  return async c=>{
    const file=join(dir,'scene'+(i++)+'.html');
    writeFileSync(file,webPage(c));
    const p=await b.page(pathToFileURL(file).href+'?manual=1&size=384x216');
    await p.ready(40000);await p.settle();t.after(()=>assert.deepEqual(p.errors(),[]));return p;
  };
}
test('07 and 08 HDR, moving geometry, temporal accumulation, dynamic lights and reset',async t=>{
  const open=await harness(t);
  const p=await open(compile(join(ROOT,'examples/cinema/main.wl'),{portable:true}));
  const set=patch=>p.ev('wl.world.cinema.set('+JSON.stringify(patch)+');wl.world.cinema.reset();true');
  const off={gi:0,reflection:0,contact:0,scatter:0,taa:0,shutter:0,aperture:0,flare:0,exposure:0,saturation:1,contrast:1};
  await set(off);
  const ref=await p.pixels();
  const changes={};
  for(const [key,v] of Object.entries({gi:1,reflection:1,contact:1,scatter:.03,aperture:16,flare:1,exposure:-1,saturation:0,contrast:2})){
    await set({...off,[key]:v});
    const d=diff(ref,await p.pixels());changes[key]=d.max;
    assert.ok(d.max>0,'Inactive '+key);
  }
  await set({...off,shutter:1,taa:.7});
  await p.pixels();
  await p.ev('wl.step(6);true');const moving=await p.pixels();
  await set(off);const still=await p.pixels();
  assert.ok(diff(moving,still).max>1);
  const info=await p.ev(`(async()=>{
    const w=wl.world,c=w.cinema;
    c.lights(Array.from({length:4096},(_,i)=>({position:[Math.sin(i)*3,i%6-3,0],color:[.1,.05,.04],radius:1})));
    await wl.pixels();const snap=await w.snapshot();c.lights([]);c.set({exposure:2});
    w.restore(snap);
    return {stats:c.stats,exposure:c.save().patch.exposure,errors:wl.renderer.errors};
  })()`);
  assert.equal(info.stats.extraLights,4096);assert.equal(info.stats.history,0);
  assert.ok(info.stats.peakTile>0&&info.stats.peakTile<=48);assert.equal(info.exposure,0);assert.deepEqual(info.errors,[]);
  t.diagnostic(JSON.stringify({changes,...info.stats}));
});
test('07.03 off-screen triangle reflected in a front face, moved, restored, then cleared',async t=>{
  const open=await harness(t);
  const p=await open(build(`use s from "std/stock"
cinema {reflection:1.0,rayTriangles:8}
material Mirror {surface(q){return Surface{normal:q.normal,albedo:vec3(0.9),rough:0.1,metal:1.0}}}
world {place s.Block with Mirror at Transform{scale:vec3(1.4,1.4,0.5)}}`,{portable:true}));
  const base=await p.pixels();
  await p.ev(`window.obj={positions:[-15,-15,9,15,-15,9,15,15,9,-15,15,9],indices:[0,1,2,0,2,3],radiance:[6,0,0]};
    wl.world.cinema.geometry([obj]);true`);
  const red=await p.pixels();
  assert.ok(diff(base,red).max>60);
  await p.ev('wl.world.cinema.geometry([{...obj,offset:[120,0,0]}]);true');
  const shift=await p.pixels();assert.ok(diff(base,shift).meanAbs<.2);
  await p.ev('wl.world.cinema.geometry([obj]);true');assert.ok(diff(red,await p.pixels()).meanAbs<.2);
  await p.ev('wl.world.cinema.geometry([]);true');assert.ok(diff(base,await p.pixels()).meanAbs<.2);
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
});
test('07.04 weighted transparency is independent of submission order',async t=>{
  const open=await harness(t);
  async function draw(swap){
    const p=await open(build(`use s from "std/stock"
cinema {oit:true}
material Sheet blend {surface(q){return Surface{normal:q.normal,unlit:true,albedo:vec3(0.0),glow:q.tint.xyz,opacity:0.4}}}
world {
 place s.Block with Sheet at Transform{pos:vec3(0.0,0.0,0.0),scale:vec3(1.5,1.5,0.1)} tint vec4(${swap?'1.0,0.0':'0.0,1.0'},0.2,1.0)
 place s.Block with Sheet at Transform{pos:vec3(0.0,0.0,0.0),scale:vec3(1.5,1.5,0.1)} tint vec4(${swap?'0.0,1.0':'1.0,0.0'},0.2,1.0)
}`,{portable:true}));
    assert.equal(await p.ev('wl.world.cinema.stats.oit'),true);
    const pix=await p.pixels();assert.deepEqual(await p.ev('wl.renderer.errors'),[]);return pix;
  }
  const a=await draw(true),b=await draw(false);
  const i=4*(108*384+192);
  assert.ok(a[i]>50&&a[i+1]>50);assert.ok(diff(a,b).max<=2);
});
