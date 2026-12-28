import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {webPage} from '../src/web.mjs';
import {focus} from './focus.mjs';
import {openPages,digest} from './scatter-beam.mjs';
import {linearFrame} from './ray-linear.mjs';
import {press} from './resident-rays.mjs';
import {build} from './fold-flux/build.mjs';
import {reference} from './fold-flux-reference.mjs';

function page(path,transform=s=>s,release=false){
  const entry=join(ROOT,path);
  const c=focus(transform(readFileSync(entry,'utf8')),{entry,release});
  assert.ok(c.proof.ok);assert.deepEqual(c.diags.json(),[]);
  return webPage(c);
}
const example='examples/solar-response/main.wl';

test('a unit solar response attenuates direct sun once and preserves the local lamp',async()=>{
  await openPages(320,{card:page(example)},open=>open('card',async p=>{
    async function samples(...keys){
      await press(p,...keys);
      const {hdr}=await linearFrame(p,[85,90,236,91]);
      return [0,75,150].map(x=>hdr.slice(x*3,x*3+3));
    }
    const daylight=await samples(),dark=await samples('Space'),lamp=await samples('KeyL');
    const both=await samples('Space');
    assert.deepEqual(daylight[0],[0,0,0]);
    assert.ok(daylight[2].every(x=>x>0));
    assert.ok(dark.flat().every(x=>x===0));
    assert.ok(lamp.flat().every(x=>x>.005));
    // A raster-only page uses R11G11B10 if the feature is present.
    // Adjacent representable values bracket the physical answer.
    const packed=await p.ev('wl.renderer.device.features.has("rg11b10ufloat-renderable")');
    const ulp=(v,i)=>2**(Math.max(-14,Math.floor(Math.log2(v)))-(packed?(i%3===2?5:6):10));
    for(const [i,a] of [.25,1,2].entries()){
      const expected=.5*[1,.75,.5][i]*Math.exp(-a);
      const step=ulp(expected,i);
      assert.ok([Math.floor(expected/step)*step,Math.ceil(expected/step)*step].includes(daylight[1][i]),
        JSON.stringify(daylight));
    }
    for(const [i,v] of both.flat().entries()){
      const a=daylight.flat()[i],b=lamp.flat()[i];
      assert.ok(Math.abs(v-a-b)<=ulp(v,i)+ulp(a,i)+ulp(b,i));
    }
  }));
});

test('reflected inverse response uses the interpolated phase and falls back at negative azimuth',async()=>{
  const solved=page('tests/triptych-frame/solved/main.wl',s=>s.replace('H:i32=1080','H:i32=180'));
  const guided=build('triptych',9,'guided').page;
  await openPages(320,{solved,guided},async open=>{
    async function reverse(p){
      await press(p,'KeyR');
      await p.ev('wl.step(180)');
      const data=await linearFrame(p,[0,0,320,180]);
      const phase=await p.ev('wl.state("main.seconds")');
      assert.equal(phase,-3.016664505004883);
      return [digest(new Float32Array(data.hdr)),digest(data.rgba)];
    }
    const actual=await open('solved',async p=>{
      for(const alpha of [.625,.5,0]){
        const rgba=await p.ev('wl.pixels('+alpha+').then(x=>Array.from(x))');
        const phase=Math.fround(alpha/60);
        assert.equal(await p.ev('wl.world.compute.read("timeValue").then(a=>a[0])'),phase);
        const {hdr}=await linearFrame(p,[140,29,141,30],rgba);
        const ref=reference(140,29,320,phase);
        assert.ok(ref.complete);
        for(let i=0;i<3;i++)assert.ok(Math.abs(hdr[i]/ref.rgb[i]-1)<.01);
      }
      return reverse(p);
    });
    assert.deepEqual(actual,await open('guided',reverse));
  });
});
