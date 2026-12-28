import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-particle-table.wl',import.meta.url);
const program=readFileSync(file,'utf8');
const key=async(p,code)=>{await p.key(code,true);await p.key(code,false);};
const digest=a=>createHash('sha256').update(a).digest('hex');
const roi=[153,82,167,98];
// The 14x16 crop lies entirely in the projected filter shadow but the
// camera rays never pass through it. Light travels through a 0.35 slab.
function reference(x,y,{count,bias,power,filter,dust=true}){
  if(!count||!dust)return [0,0,0];
  const dx=(x-159.5)/180,dy=(89.5-y)/180;
  const a=1.5-dx*5.996,b=-dy*5.996;
  const dist=Math.hypot(a,b,1.5);
  const mu=(a*dx+b*dy+1.5)/(dist*Math.hypot(dx,dy,1));
  const g=Math.min(.95,Math.max(-.95,bias));
  const k=g*(1.55-.55*g*g);
  const phase=(1-k*k)/Math.max(.001,1-k*mu)**2;
  const energy=.125*power*phase*(1-(dist/5)**4)**2/(dist**2+.35);
  const length=filter ? .35*dist/1.5:0;
  return [.85*12,.65*8,.95*4].map((v,i)=>v*energy*Math.exp(-length*[.1,1,2.5][i]));
}

test('07.03 particle scattering reads a GPU property and the last active table light through a finite medium',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    async function check(count,bias=.4,filter=false,power=1,dust=true){
      const patch={count,bias,power};
      await p.ev('wl.io.write('+JSON.stringify(patch)+');wl.step(1)');
      const frame=await linearFrame(p,roi);
      const controls={...patch,filter,dust},hash=digest(frame.rgba);
      checkLinear(t,frame,(x,y)=>reference(x,y,controls),{...controls,hash},672);
      return hash;
    }
    const initial=await check(1);
    for(const count of [31,32,33,63,64,65,1024,4096])assert.equal(await check(count),initial);
    const dark=await check(0);
    assert.notEqual(initial,dark);
    assert.equal(await check(4096,.4,false,0),dark);
    const iso=await check(4096,0);
    const polarized=await check(4096,-.35);
    assert.equal(new Set([iso,initial,polarized]).size,3);
    await key(p,'Space');
    const shadow=await check(4096,.4,true);
    assert.notEqual(shadow,initial);
    await key(p,'KeyP');
    await check(4096,.4,true,1,false);
    await key(p,'KeyP');
    assert.equal(await check(4096,.4,true),shadow);
    await key(p,'Space');
    assert.equal(await check(4096),initial);
    const stats=await p.ev('({reads:wl.world.compute.stats.downloaded,bytes:wl.world.compute.stats.bytes,bindings:wl.world.cinema.stats.rayStorageBindings,switches:wl.world.cinema.stats.rayStorageSwitches})');
    assert.deepEqual(stats,{reads:0,bytes:32,bindings:1,switches:1});
  });
});

// Opaque particle surfaces use the single-hit visibility path, even in
// a build without thin layers or participating media.
test('07.03 an opaque particle surface responds to an opaque shadow without layers',async t=>{
  const run=await harness(t);
  const source=program.replace('rayMedia:true,reflectionLayers:2,','')
    .replace('Mist blend two_sided','Mist')
    .replace('4.0),NO_ROTATION','4.0),yaw(180deg)')
    .replace('with Filter at','with Mirror at');
  await run({source},async p=>{
    await p.ev('wl.step(1)');
    const lit=await linearFrame(p,roi);
    checkLinear(t,lit,(x,y)=>reference(x,y,{count:4096,bias:.4,power:1}),{opaque:true,hash:digest(lit.rgba)},672);
    await key(p,'Space');
    await p.ev('wl.step(1)');
    const dim=await linearFrame(p,roi);
    checkLinear(t,dim,()=>[0,0,0],{opaque:true,blocked:true,hash:digest(dim.rgba)},672);
    await key(p,'Space');
    await p.ev('wl.step(1)');
    assert.equal(digest(await p.pixels()),digest(lit.rgba));
  });
});

// A real closed medium and a reflected particle share the phase functions.
test('07.03 particle surface and closed volume respond independently on the same path',async t=>{
  const source=readFileSync(new URL('../acceptance/07/mirror-scatter.wl',import.meta.url),'utf8')
    .replace('world{',`input grain:f32=0.5
uniform tilt:f32=0.5
material Grain {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.5),particle:true,phase:tilt}}
}
world{`)
    .replace('with s.Lamp at transform(vec3(0.0,0.0,8.0)','with Grain at transform(vec3(0.0,0.0,8.0)')
    .replace(' radiance vec3(0.015,0.031,0.07)','')
    .replace('on view(_a){','on view(_a){\n  tilt=grain')
    .replaceAll('cone:9deg','cone:60deg');
  const run=await harness(t);
  await run({source},async p=>{
    const take=async grain=>{
      await p.ev('wl.io.write({grain:'+grain+'});wl.step(1)');
      return digest(await p.pixels());
    };
    const a=await take(.5),b=await take(-.5);
    await key(p,'Space');
    const c=await take(-.5),d=await take(.5);
    assert.equal(new Set([a,b,c,d]).size,4);
    await key(p,'Space');
    assert.equal(await take(.5),a);
    t.diagnostic(JSON.stringify({closed:true,hashes:[a,b,c,d]}));
  });
});
