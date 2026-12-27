import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {png} from '../src/image.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-chain.wl',import.meta.url);
const code=readFileSync(file,'utf8');
const start={animate:false,rail:0,shift:0,gain:1,shutter:0,hide:false,fold:true,finish:.05,alloy:1};
const region=[112,63,208,117];
const blue=[.04,.12,.26],orange=[.27,.06,.025];

// Unfolding two parallel 45-degree mirrors turns the three reflected
// segments into a single straight line. At pinhole slopes u,v, a point
// along that line at unfolded depth L has offsets L*u,L*v. This reference
// uses no triangle data, acceleration structures or captured pixels.
function expected(x,y,s,bounces,power){
  const u=(x-159.5)/480,v=(89.5-y)/480,norm=Math.hypot(u,v,1);
  const span=4+s.rail;
  // Visible mirror is at z=0, biased .002 * eye depth toward the eye.
  const z=1.996;
  // Throughout this region both rectangular folding mirrors cover the
  // ray. Check this geometrically, including the asymmetry away from centre.
  for(const length of [(z+5)/(1-u),(z+5+span)/(1-u)]){
    assert.ok(Math.abs(length*u)*Math.SQRT2<2 && Math.abs(length*v)<1.2);
  }
  const inside=(length,dx,halfW,halfH)=>{
    const edge=Math.min(halfW-Math.abs(u*length+dx),halfH-Math.abs(v*length));
    // The reference ignores sub-millimetre offsets on the intermediate
    // surfaces. Exclude only samples right on a shutter or emitter edge.
    return Math.abs(edge)<.005?null:edge>0;
  };
  const near=s.shutter===1 && inside(z+3.3,0,.22,.34);
  const middle=s.shutter===2 && inside(z+5+2,0,.37,.52);
  const far=s.shutter===3 && inside(z+6.7+span,s.rail,.55,.65);
  const end=z+(s.probe===2?5:8)+span;
  const signal=inside(end,s.rail-s.shift,1.75,.95);
  if([near,middle,far,signal].includes(null))return null;
  // Both fold normals have the same incidence cosine along this path.
  const edge=(1-(1-u)/(Math.SQRT2*norm))**5;
  const mix=(local,incoming,albedo,metal,rough)=>{
    const t=Math.max(0,Math.min(1,(rough-.15)/.7));
    const smooth=1-t*t*(3-2*t);
    return local.map((c,k)=>{
      const f0=.04*(1-metal)+albedo[k]*metal;
      return c+(incoming[k]-c)*power*smooth*(f0+(1-f0)*edge);
    });
  };
  let color=blue;
  if(near)color=[.95,.1,.14];
  else if(bounces>=2&&(middle||s.fold)){
    let second=orange;
    // An unfolded line magnifies a screen pixel by travelled axial
    // distance / focal length. Its horizontal axis lies along +Z after
    // one 45-degree fold and along +X after both. Down remains -Y.
    const pitch=end/480;
    const footprint=[.18+10*pitch,.19+6*pitch,.63-8*pitch];
    if(s.probe===2)second=footprint;
    else if(middle)second=[.15,.9,.21];
    else if(bounces>=3 && (far||(!s.hide&&signal))){
      const a=.5-(u*end+s.rail-s.shift)/3.5,b=.5-v*end/1.9;
      const wave=.36+.22*Math.cos(2*Math.PI*(2*a+3*b))-.1*u/norm;
      const terminal=s.probe===3?footprint:far?[.17,.26,.97]:[.08+.8*a,.08+.8*b,wave].map(c=>s.gain*c);
      second=mix(orange,terminal,[.92,.96,.71],1,.05);
    }
    color=mix(blue,second,[.88,.74,.96],s.alloy,s.finish);
  }
  return color.map(c=>power*c);
}

function compare(t,frame,s,bounces=3,power=1){
  checkLinear(t,frame,(x,y)=>expected(x,y,s,bounces,power),{s,bounces,power},15001);
}
async function render(t,p,patch={},bounces=3,power=1){
  const s={...start,...patch};
  await p.ev('wl.io.write('+JSON.stringify(s)+');wl.step(1)');
  const frame=await linearFrame(p,region);
  assert.deepEqual(await p.ev('[wl.stats().views[0].instances,wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),
    [1,4+2*(Number(s.fold)+Number(!s.hide)+Number(s.shutter>0)),[]]);
  compare(t,frame,s,bounces,power);
  return frame.rgba;
}

test('07.03 three mirrors carry a moving WL signal across hidden surfaces and independent shutters',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    await p.settle();
    const baseline=await render(t,p);
    for(const patch of [{shutter:1},{shutter:2},{shutter:3},{hide:true},{fold:false},
      {rail:.42},{rail:-.4,shift:.73},{gain:.54},{finish:.49,alloy:.65},{alloy:0},{finish:.9}]){
      assert.ok(!(await render(t,p,patch)).equals(baseline),JSON.stringify(patch));
    }
    assert.deepEqual(await render(t,p),baseline);
  });
});

test('07.03 bounce limit, per-surface attenuation and unlit termination agree with the unfolded path',async t=>{
  const run=await harness(t);
  for(const [bounces,power] of [[1,1],[2,1],[3,.56],[8,1]]){
    const source=code.replace('reflectionBounces:3','reflectionBounces:'+bounces)
      .replace('reflection:1.0','reflection:'+power.toFixed(2));
    await run({source},async p=>{
      await render(t,p,{},bounces,power);
      if(bounces===8)for(const shutter of [1,2,3])await render(t,p,{shutter},bounces,power);
    });
  }
});

test('07.03 offline release responds to mirror motion through public ports',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    assert.equal(await p.ev('!wl.prog&&document.getElementById("trap").hidden'),true);
    for(const patch of [{},{rail:.32,shift:-.31},{shutter:2},{}]){
      const s={...start,...patch};
      await p.ev('wl.io.write('+JSON.stringify(s)+')');
      const pose=[4+s.rail,4+s.shift,s.shutter];
      assert.ok(await p.until('wl.io.read().optics.every((v,i)=>Math.abs(v-'+JSON.stringify(pose)+'[i])<.00001)'));
      await p.ev('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))');
      const frame=png(await p.shot());
      assert.deepEqual([frame.width,frame.height],[320,180]);
      compare(t,await linearFrame(p,region,frame.rgba),s);
    }
  },true);
});

// No emissive endpoint. The path alternates between two parallel panels
// and must stop exactly on the final requested surface. Each back panel
// contributes (1-r)*glow and passes r to the front panel. The front panel
// mirrors all of it and emits nothing. Eight legs therefore sum to
// glow*(1-r^4) rather than converging to glow or stopping on the first pass.
const cavity=`use s from "std/stock"
cinema {reflection:1.0,reflectionBounces:8,rayMaterials:true,rayTriangles:4,curve:"linear"}
material Front {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.05}}
}
material Back {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.86,0.64,0.43),metal:1.0,
    rough:0.05,glow:vec3(0.83,0.67,0.34)}}
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Front at transform(vec3(0.0),NO_ROTATION,vec3(4.0,2.4,1.0))
  place s.Panel with Back at transform(vec3(0.0,0.0,5.0),quat(0.0,1.0,0.0,0.0),vec3(4.0,2.4,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.37069590}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}`;

test('07.03 eight reflected segments revisit the same faces, then stop at the assigned depth',async t=>{
  const run=await harness(t);
  await run({source:cavity},async p=>{
    await p.settle();
    const frame=await linearFrame(p,[144,80,176,100]);
    assert.deepEqual(await p.ev('[wl.stats().views[0].instances,wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),[1,4,[]]);
    const tint=[.86,.64,.43],glow=[.83,.67,.34];
    checkLinear(t,frame,(x,y)=>{
      const edge=(1-1/Math.hypot((x-159.5)/480,(89.5-y)/480,1))**5;
      return glow.map((g,k)=>g*(1-(tint[k]+(1-tint[k])*edge)**4));
    },{cavity:true},1920);
  });
});

test('07.03 a reflected pixel footprint turns onto Z, then X again, and grows over every segment',async t=>{
  const run=await harness(t);
  for(const legs of [2,3]){
    const axis=legs===2?'z':'x';
    let source=code.replace(/    let wave=[^\n]*\n    let color=[^\n]*/,
      '    let color=vec3(0.18+10.0*f.worldDx.'+axis+',0.19-6.0*f.worldDy.y,0.63-8.0*f.pixelSpan)');
    if(legs===2)source=source
      .replace('draw s.Panel with Return','draw s.Panel with Signal')
      .replace('yaw(-45deg)','yaw(-90deg)');
    await run({source},async p=>{
      for(const rail of [-.25,0,.25]){
        const s={...start,rail,hide:legs===2};
        await p.ev('wl.io.write('+JSON.stringify(s)+');wl.step(1)');
        const frame=await linearFrame(p,region);
        assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
        compare(t,frame,{...s,probe:legs});
      }
    });
  }
});

// One thin sheet per reflected segment. The panels are deliberately drawn
// in reverse optical order. Their unequal sizes and UV gradients distinguish
// the three intersections even when all authored alpha values are equal.
const filteredCode=code
  .replace('rayTriangles:10','rayTriangles:18,reflectionLayers:1')
  .replace('material Front {',`input alphaByLeg:vec3=vec3(0.28,0.53,0.66)
input overflow:i32=0
input returnMix:f32=1.0
uniform returnMetal:f32=1.0
material Filter blend {
  surface(f){
    let alpha=f.tint.w*(0.60+0.30*f.uv.x+0.10*f.uv.y)
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:f.tint.xyz,opacity:alpha,unlit:true}
  }
}
material Front {`)
  .replace('metal:1.0,rough:0.05,albedo:f.tint.xyz','metal:returnMetal,rough:0.05,albedo:f.tint.xyz')
  .replace('  if fold{',`  returnMetal=returnMix
  let a=transform(vec3(0.0,0.0,3.3),back,vec3(1.4,0.84,1.0))
  let b=transform(vec3(2.0,0.0,5.0),yaw(-90deg),vec3(2.1,1.28,1.0))
  let c=transform(vec3(4.0,0.0,6.7),back,vec3(3.5,1.72,1.0))
  draw s.Panel with Filter at c tint vec4(0.09,0.21,0.88,alphaByLeg.z)
  draw s.Panel with Filter at b tint vec4(0.18,0.83,0.10,alphaByLeg.y)
  draw s.Panel with Filter at a tint vec4(0.91,0.15,0.04,alphaByLeg.x)
  if overflow==1{
    draw s.Panel with Filter at transform(vec3(0.0,0.0,3.55),back,a.scale) tint vec4(1.0)
  }
  if overflow==2{
    draw s.Panel with Filter at transform(vec3(2.25,0.0,5.0),yaw(-90deg),b.scale) tint vec4(1.0)
  }
  if overflow==3{
    draw s.Panel with Filter at transform(vec3(4.0,0.0,7.0),back,c.scale) tint vec4(1.0)
  }
  if fold{`);

// Compose from the source back to the eye, alternating transmission and
// reflection. At an over-budget sheet the segment stops on its last
// opaque radiance. The extra white sheet must never contribute.
function filtered(x,y,s){
  const u=(x-159.5)/480,v=(89.5-y)/480,norm=Math.hypot(u,v,1);
  const eye=1.996,span=4+s.rail,depth=eye+span+8;
  const a=.5-(u*depth+s.rail-s.shift)/3.5,b=.5-v*depth/1.9;
  assert.ok(a>0&&a<1&&b>0&&b<1);
  const terminal=[.08+.8*a,.08+.8*b,.36+.22*Math.cos(2*Math.PI*(2*a+3*b))-.1*u/norm];
  const cover=(leg,rgb,L,U,height,behind,fallback)=>{
    const V=.5-L*v/height;
    assert.ok(U>0&&U<1&&V>0&&V<1);
    const alpha=s.alphaByLeg[leg-1]*(.60+.30*U+.10*V);
    const base=s.overflow===leg?fallback:behind;
    return rgb.map((c,k)=>c*alpha+base[k]*(1-alpha));
  };
  const reflect=(incoming,local,tint,metal,rough)=>{
    const t=Math.max(0,Math.min(1,(rough-.15)/.7));
    const fr=(1-(1-u)/(Math.SQRT2*norm))**5;
    return tint.map((c,k)=>{
      const f0=.04+metal*(c-.04),r=(fr+(1-fr)*f0)*(1-t*t*(3-2*t));
      return incoming[k]*r+local[k]*(1-r);
    });
  };
  const L3=eye+6.7+span,L2=eye+5+2,L1=eye+3.3;
  const last=cover(3,[.09,.21,.88],L3,.5-(u*L3+s.rail)/3.5,1.72,terminal,orange);
  const right=reflect(last,orange,[.92,.96,.71],s.returnMix,.05);
  const middle=cover(2,[.18,.83,.10],L2,.5+u*L2/2.1,1.28,right,blue);
  const left=reflect(middle,blue,[.88,.74,.96],s.alloy,s.finish);
  return cover(1,[.91,.15,.04],L1,.5-u*L1/1.4,.84,left,[0,0,0]);
}

test('07.03 a one-layer budget resets at each of three reflections and truncates only the overflowing segment',async t=>{
  const run=await harness(t);
  await run({source:filteredCode},async p=>{
    const render=async patch=>{
      const s={...start,alphaByLeg:[.28,.53,.66],returnMix:1,overflow:0,...patch};
      await p.ev('wl.io.write('+JSON.stringify(s)+');wl.step(1)');
      const frame=await linearFrame(p,region);
      assert.deepEqual(await p.ev('[wl.stats().views[0].instances,wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),
        [1,s.overflow?16:14,[]]);
      checkLinear(t,frame,(x,y)=>filtered(x,y,s),{combined:true,patch},15552);
      return frame.rgba;
    };
    const initial=await render({});
    for(const patch of [{alphaByLeg:[0,0,0]},{alphaByLeg:[.8,.8,.8]},{rail:.20,shift:.12},
      {finish:.44,alloy:.52},{returnMix:.18},{overflow:1},{overflow:2},{overflow:3}]){
      assert.ok(!(await render(patch)).equals(initial),JSON.stringify(patch));
    }
    assert.deepEqual(await render({}),initial);
  });
});
