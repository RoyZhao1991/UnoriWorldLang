import test from 'node:test';
import assert from 'node:assert/strict';
import {focus,source,matchedVolume} from './focus.mjs';
import {webPage} from '../src/web.mjs';
import {openPages} from './scatter-beam.mjs';
import {linearFrame} from './ray-linear.mjs';
import {frame} from './grazing-replay.mjs';
import {press} from './resident-rays.mjs';

const crop=[154,86,166,94];
const changing=source.replace('state k:',`state angle:f32=0.53deg
on key "KeyF" down {angle=2deg}
on key "KeyP" down {angle=0.0}
on key "KeyD" down {angle=0.53deg}
state k:`).replace('sun{dir:','sun{source_angle:angle,dir:');
function build(text){
  const c=focus(text);
  assert.ok(c.proof?.ok,JSON.stringify(c.diags.json()));
  assert.equal(c.report.rayPlan.features.solarDiskSamples,16);
  return c;
}
const read=async p=>(await linearFrame(p,crop)).hdr;
const error=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));
async function capture(p,losses=0){
  const {state,hdr,rgba,faces}=await p.ev('('+frame+')(0,320,'+losses+')');
  return {state,hdr,rgba,faces};
}

test('07.03 finite-disk flux through a matched scattering core, with particles and deep water',async t=>{
  const mixed=build(matchedVolume(changing)),plain=build(changing);
  const f=mixed.report.rayPlan.features;
  assert.ok(!f.pairedProbes&&f.scatter&&f.deep&&f.particle&&f.gradients);
  assert.ok(plain.report.rayPlan.features.pairedProbes);
  const pages={plain:webPage(plain),mixed:webPage(mixed)},saved=[];
  await openPages(320,pages,async open=>{
    for(const id of Object.keys(pages))await open(id,async p=>{
      const initial=await capture(p);
      assert.equal(initial.faces,id==='plain'?16:32);
      const series=[];
      for(const k of ['KeyD','KeyP','KeyF','Digit2','Digit1','Digit8','Digit7']){
        await press(p,k);
        const a=await read(p);
        assert.ok(a.every(v=>Number.isFinite(v)&&v>=0));
        series.push(a);
      }
      assert.notDeepEqual(series[1],series[2]);
      assert.deepEqual(series[4],series[6]);
      assert.ok(Math.max(...series[5])<Math.max(...series[4]));
      if(id==='plain')saved.push(...series);
      else{
        const maxima=series.map((v,i)=>error(v,saved[i]));
        t.diagnostic(JSON.stringify({maxima}));
        assert.ok(Math.max(...maxima)<.002);
      }
    });
  });
});

test('07.03 disk sampling leaves local lights, glow, and disabled Sun untouched through GPU recovery',async()=>{
  const scene=changing.replace('albedo:vec3(0.5','glow:vec3(0.03,0.02,0.01),albedo:vec3(0.5')
    .replace('  grade{','  light{at:vec3(-1.0,0.0,8.0),color:vec3(4.0,2.0,1.0),radius:10.0}\n  grade{');
  await openPages(320,{scene:webPage(build(scene))},open=>open('scene',async p=>{
    await press(p,'KeyS','KeyP');
    const lamp=await read(p);
    assert.ok(lamp.every(x=>x>.015));
    for(const k of ['KeyD','KeyF','Digit5']){
      await press(p,k);
      assert.deepEqual(await read(p),lamp);
    }
    await press(p,'KeyS');
    const half=await read(p);
    await press(p,'Digit4');
    const straight=await read(p);
    await press(p,'Digit6');
    const full=await read(p);
    assert.ok(error(full,straight)>.01);
    assert.ok(error(half,straight.map((v,i)=>.5*(v+full[i])))<.001);
    const before=await capture(p);
    await p.ev('wl.renderer.device.destroy()');
    assert.ok(await p.until('wl.recovered===1',20000));
    await p.settle();
    assert.deepEqual(await capture(p,1),before);
    await press(p,'KeyP');
    assert.notEqual((await capture(p,1)).hdr,before.hdr);
    await press(p,'KeyF');
    assert.equal((await capture(p,1)).hdr,before.hdr);
  }));
});

test('07.03 a rough interface retains its exclusion while the same smooth budget can focus a disk',async()=>{
  const smooth=changing.replace('curve:', 'rayRoughSamples:2,curve:');
  const rough=smooth.replace('boundary:true,rough:0.0','boundary:true,rough:0.25');
  const pages={smooth:webPage(build(smooth)),rough:webPage(build(rough))};
  await openPages(320,pages,async open=>{
    for(const name of Object.keys(pages))await open(name,async p=>{
      const lit=await capture(p);
      await press(p,'Digit4');
      const plain=await capture(p);
      for(const k of ['rgba','hdr'])assert.equal(lit[k]===plain[k],name==='rough');
    });
  });
});

test('07.03 above-white HDR ties round to even across all sixteen normal exponents',async()=>{
  // The mirrored screen emits exact f32 halfway values. With daylight
  // disabled its transport has no reflected ambient or direct component.
  const text=changing.replace('state k:',`state factor:f32=1.0
on key "KeyM" down {factor=factor*2.0}
uniform level:f32=1.0
state k:`).replace('on view(_a){','on view(_a){\n  level=factor')
    .replace('albedo:vec3(0.5','glow:level*vec3(1.00048828125,1.00146484375,1.0004884004592896),albedo:vec3(0.5');
  await openPages(320,{scene:webPage(build(text))},open=>open('scene',async p=>{
    for(let i=0;i<=15;i++){
      await press(p,i?'KeyM':'KeyS');
      const {hdr}=await linearFrame(p,[159,89,160,90]);
      assert.deepEqual(hdr,[1,1+2/1024,1+1/1024].map(v=>v*2**i));
    }
  }));
});

test('07.03 passing Sun through a WL local preserves dynamic disk, point and occlusion frames',async()=>{
  const other=changing.replace(/  sun(\{[^\n]+\})/,'  let target=Sun$1\n  set_sun(target)');
  assert.notEqual(other,changing);
  const pages={statement:webPage(build(changing)),setter:webPage(build(other))};
  await openPages(320,pages,open=>open('statement',a=>open('setter',async b=>{
    const images=new Set();
    for(const key of ['KeyD','KeyP','KeyF','Digit8','Digit7','KeyD']){
      for(const p of [a,b])await press(p,key);
      const x=await capture(a);
      assert.deepEqual(x,await capture(b));
      images.add(x.hdr);
    }
    assert.equal(images.size,4);
  })));
});
