import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {checkLinear,linear,linearFrame} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-masks.wl',import.meta.url);
const scene=readFileSync(file,'utf8');
const rect=[104,54,216,126];
const defaults={coral:.5,teal:.5,violet:.3,patterned:true,swap:false,direct:false,film:true};
const key=async(p,code)=>{await p.key(code,true);await p.key(code,false);};
const digest=b=>createHash('sha256').update(b).digest('hex');
const coral=[.92,.18,.06],teal=[.035,.71,.86],violet=[.28,.06,.54],ground=[.015,.027,.082];
const extinction=[.6,.03,.35];

// Use four independent raster samples, not accumulated layer opacity.
// WGSL round uses nearest-even at exactly representable half-way points.
function mask(a){
  const z=Math.max(0,Math.min(4,4*a)),k=Math.floor(z);
  const n=z-k===.5?k+(k&1):Math.round(z);
  return [0,1,9,13,15][n];
}
function oracle(x,y,v,glass){
  const dx=(x-159.5)*(v.direct?-1:1)/180,dy=(89.5-y)/180;
  function panel(rgb,a,center,z){
    if(v.patterned){
      const u=dx*(z+1.996)-center,w=dy*(z+1.996);
      a+=.47*Math.cos(6*Math.hypot(u,w)-1.75*u);
      // Skip only procedural values close to a rounding boundary.
      if(Math.abs(4*a-Math.round(4*a-.5)-.5)<.0002)return;
    }
    return {rgb,bits:mask(a)};
  }
  const first=panel(coral,v.coral,-1.1,v.swap?4:3);
  const second=panel(teal,v.teal,1.1,v.swap?3:4);
  if(!first||!second)return;
  const [near,far]=v.swap?[second,first]:[first,second];
  const thickness=glass ? .25*Math.hypot(1,dx,dy) : 0;
  const rgb=[0,0,0];
  for(const lane of [1,2,4,8]){
    for(let c=0;c<3;c++){
      let value=far.bits&lane?far.rgb[c]:ground[c];
      if(v.film)value+=(violet[c]-value)*v.violet;
      if(glass)value*=Math.exp(-extinction[c]*thickness);
      if(near.bits&lane)value=near.rgb[c];
      rgb[c]+=.25*value;
    }
  }
  return rgb;
}

async function frame(t,p,options,glass=false){
  const v={...defaults,...options};
  await p.ev('wl.io.write('+JSON.stringify({coral:v.coral,teal:v.teal,violet:v.violet})+');wl.step(1)');
  const image=await linearFrame(p,rect);
  const hash=digest(image.rgba);
  if(v.direct&&v.patterned){
    // Screen-space ambient occlusion is applied after the linear snapshot.
    // The raster depth steps can darken all three channels together, while
    // the mirror has one depth. Compare raw HDR and check common dimming.
    let error=0,mean=0,spread=0,minFactor=1,count=0;
    for(let y=rect[1];y<rect[3];y++)for(let x=rect[0];x<rect[2];x++){
      const ref=oracle(x,y,v,glass);
      if(!ref)continue;
      const i=((y-rect[1])*(rect[2]-rect[0])+x-rect[0])*3;
      const shown=ref.map((_,c)=>linear(image.rgba[(320*y+x)*4+c]));
      const axis=ref.indexOf(Math.max(...ref));
      const factor=Math.min(1,shown[axis]/ref[axis]);
      minFactor=Math.min(minFactor,factor);
      for(let c=0;c<3;c++){
        const delta=Math.abs(ref[c]-image.hdr[i+c]);
        error=Math.max(error,delta);
        mean+=delta;count++;
        spread=Math.max(spread,Math.abs(shown[c]-factor*ref[c]));
      }
    }
    mean/=count;
    t.diagnostic(JSON.stringify({direct:true,patterned:true,count,error,mean,spread,minFactor,hash}));
    assert.ok(count>=24130&&error<.002&&mean<.0005&&spread<.012&&minFactor>.45);
  }else checkLinear(t,image,(x,y)=>oracle(x,y,v,glass),{...options,glass,hash},v.patterned?24130:24192);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  return hash;
}

test('07.03 four-sample coverage agrees across a mirror and its virtual camera, with an intervening blend film',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    const initial=await frame(t,p,{});
    await key(p,'KeyV');await frame(t,p,{direct:true});
    await key(p,'KeyV');await key(p,'KeyM');
    const flat={patterned:false};
    const mixed=await frame(t,p,flat);
    await key(p,'KeyB');
    const bare={...flat,film:false};
    const equal=await frame(t,p,bare);
    assert.notEqual(mixed,equal);
    for(const [coral,teal] of [[.25,.75],[.75,.25],[.125,.625],[.375,.875],[0,0],[1,1]])
      await frame(t,p,{...bare,coral,teal});
    await key(p,'Space');
    assert.notEqual(await frame(t,p,{...bare,swap:true}),equal);
    await key(p,'KeyB');
    await frame(t,p,{...flat,coral:.75,teal:.25,swap:true,violet:.19});
    await key(p,'KeyV');await frame(t,p,{...flat,coral:.75,teal:.25,swap:true,violet:.19,direct:true});
    await key(p,'KeyV');await key(p,'Space');await key(p,'KeyM');
    assert.equal(await frame(t,p,{}),initial);
  });
});

test('07.03 an absorbing film transmits only uncovered samples to the farther mask',async t=>{
  const run=await harness(t);
  const source=scene.replace('reflectionLayers:3','reflectionLayers:4,rayMedia:true')
    .replace('rayTriangles:10','rayTriangles:12')
    .replace('material Ground {',`material Window medium {
  surface(f){return Medium{normal:f.normal,ior:1.0,rough:0.0,thickness:0.25,absorption:vec3(0.6,0.03,0.35)}}
}
material Ground {`)
    .replace('  if film {',`  draw s.Panel with Window at transform(vec3(0.0,0.0,3.125),back,size)
  if film {`);
  // At 3.25 the virtual exit and the violet film share the same plane.
  // Transmission must include the film exactly once on either side of it.
  // Exercise both the finite-slab path and rough-enabled stack traversal
  // with a smooth primary, a zero-height relief and identical optics.
  for(const variant of [source,source.replace('rayMedia:true','rayMedia:true,rayRoughSamples:2')
    .replace('rough:0.04','rough:0.0').replace('glow:f.tint.xyz','glow:f.tint.xyz,height:f.world.x*0.0')]){
    const hashes=[];
    for(const entry of [3.125,3.25])await run({source:variant.replace('3.125',String(entry))},async p=>{
      await key(p,'KeyM');
      for(const [coral,teal] of [[.5,.5],[.25,.75],[.75,.25]])
        hashes.push(await frame(t,p,{patterned:false,coral,teal,entry,roughPath:variant!==source},true));
    });
    assert.deepEqual(hashes.slice(0,3),hashes.slice(3));
  }
});

test('07.03 closed masks on reflected sun, local and spot light connections share sample coverage',async t=>{
  const run=await harness(t);
  const source=readFileSync(new URL('../acceptance/07/lighting-reflection.wl',import.meta.url),'utf8')
    .replace('cinema {','cinema {reflectionLayers:2,')
    .replace('material Sheet {',`input entrance:f32=0.4
input exitFace:f32=0.4
uniform pair:vec2=vec2(0.4)
material Filter two_sided {
  surface(f){
    let a=if f.world.z>4.5 {pair.x} else {pair.y}
    return Surface{normal:f.normal,albedo:vec3(0.0),opacity:a,unlit:true}
  }
}
material Sheet {`)
    .replace('on view(_a){','on view(_a){\n  pair=vec2(entrance,exitFace)')
    .replace('with s.Lamp','with Filter');
  await run({source},async p=>{
    for(const light of ['sun','local','spot']){
      async function measure(block,entrance=.4,exitFace=.4){
        const patch={block,entrance,exitFace,cone:light==='spot',sunlight:light==='sun' ? .5 : 0,intensity:light==='sun'?0:1};
        await p.ev('wl.io.write('+JSON.stringify(patch)+');wl.step(1)');
        return linearFrame(p,[158,88,162,92]);
      }
      const clear=await measure(false);
      assert.ok(Math.min(...clear.hdr)>.001);
      for(const [a,b,visibility] of [[.4,.4,.5],[.25,.75,.25],[.75,.25,.25],[.12,.12,1],[.9,.5,0]]){
        const shadow=await measure(true,a,b);
        let max=0;
        for(const [i,c] of shadow.hdr.entries())max=Math.max(max,Math.abs(c-clear.hdr[i]*visibility));
        t.diagnostic(JSON.stringify({light,a,b,visibility,clear:clear.hdr[0],shadow:shadow.hdr[0],max}));
        assert.ok(max<.0005);
      }
    }
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  });
});

test('07.03 a covered mirror sample reflects to another mask while uncovered samples reach the backing',async t=>{
  const run=await harness(t);
  // Rotate the nearer mask by 135 degrees. Its covered samples reflect
  // toward +X. A third mask and a lamp face the reflected direction.
  const source=scene.replace('reflectionLayers:3','reflectionBounces:2,reflectionLayers:3')
    .replace('rayTriangles:10','rayTriangles:14')
    .replace('material Mirror {',`input side:f32=0.25
material Turning two_sided {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04,opacity:f.tint.w}}
}
material Mirror {`)
    .replace('with Screen at transform(vec3(0.0,0.0,coralZ),NO_ROTATION','with Turning at transform(vec3(0.0,0.0,coralZ),yaw(135deg)')
    .replace('  if film {',`  let sideSize=vec3(1.9,3.0,1.0)
  draw s.Panel with Screen at transform(vec3(2.0,0.0,3.0),yaw(-90deg),sideSize) tint vec4(0.92,0.18,0.06,side)
  draw s.Panel with s.Lamp at transform(vec3(3.2,0.0,3.0),yaw(-90deg),sideSize) tint vec4(0.28,0.06,0.54,1.0)
  if film {`);
  await run({source},async p=>{
    await key(p,'KeyB');await key(p,'KeyM');
    for(const [a,b,c] of [[.75,.25,.25],[.25,.5,.75],[.5,.5,.5],[1,0,0],[0,.25,1]]){
      const patch={coral:a,side:b,teal:c};
      await p.ev('wl.io.write('+JSON.stringify(patch)+');wl.step(1)');
      const expected=[0,0,0];
      for(const bit of [1,2,4,8]){
        const rgb=mask(a)&bit ? (mask(b)&bit ? coral : violet) : (mask(c)&bit ? teal : ground);
        rgb.forEach((value,i)=>expected[i]+=value*.25);
      }
      checkLinear(t,await linearFrame(p,[148,76,172,104]),()=>expected,{...patch,expected},2016);
    }
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  });
});
