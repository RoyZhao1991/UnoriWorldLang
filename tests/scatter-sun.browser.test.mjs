import assert from 'node:assert/strict';
import test from 'node:test';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

// Looking backwards through a mirror. In the measured region the viewing
// rays reach the small emitter at Z=16. The oblique solar rays miss it.
// The optional card at Z=15 blocks just sunlight, either everywhere or
// only above the horizontal centre. All glass faces are real triangles.
const scene=steps=>`
use s from "std/stock"
use form from "std/form"
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:2,
  reflectionBounces:1,reflectionLayers:4,rayTriangles:32,curve:"linear",
  rayScatterSteps:${steps}}

input thickness:f32=4.0
input index:f32=1.27
input dye:vec3=vec3(0.02,0.12,0.01)
input haze:vec3=vec3(0.21,0.09,0.36)
input phase:f32=0.0
input nested:bool=false
input block:i32=0
input reverse:bool=false
input daylight:vec3=vec3(2.2,1.6,1.1)
input target:vec3=vec3(0.08,0.12,0.21)
uniform dust:vec4=vec4(0.0)

mesh Cell {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Silver {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}
}
material Shell medium two_sided {
  surface(f){
    return Medium{normal:f.normal,boundary:true,ior:f.tint.w,rough:0.0,
      absorption:f.tint.xyz,scattering:dust.xyz,phase:dust.w}
  }
}
material Core medium two_sided {
  surface(f){
    return Medium{normal:f.normal,boundary:true,ior:1.42,rough:0.0,
      absorption:vec3(0.25,0.04,0.08),scattering:vec3(0.06,0.42,0.0),phase:-0.36}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Silver at transform(vec3(0.0),NO_ROTATION,vec3(2.0,1.2,1.0)) radiance vec3(0.0)
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.39479112}
  sun{dir:vec3(0.6,0.0,if reverse {-0.8} else {0.8}),color:daylight,ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  dust=vec4(haze,phase)
  let centre=vec3(0.0,0.0,4.0+0.5*thickness)
  draw Cell with Shell at transform(centre,NO_ROTATION,vec3(16.0,12.0,0.5*thickness)) tint vec4(dye,index)
  if nested{
    draw Cell with Core at transform(centre,NO_ROTATION,vec3(11.0,8.0,0.25*thickness))
  }
  let back=quat(0.0,1.0,0.0,0.0)
  draw s.Panel with Silver at transform(vec3(0.0,0.0,16.0),back,vec3(4.0,4.0,1.0)) radiance target
  if block!=0{
    let top=if block==2 {2.0} else {0.0}
    draw s.Panel with Silver at transform(vec3(8.0,top,15.0),back,vec3(11.0,4.0,1.0)) radiance vec3(0.0)
  }
}`;

const rect=[128,70,192,110],channels=64*40*3;
const black=[0,0,0];
const base={thickness:4,index:1.27,dye:[.02,.12,.01],haze:[.21,.09,.36],phase:0,
  nested:false,block:0,reverse:false,daylight:[2.2,1.6,1.1],target:[.08,.12,.21]};
const core={index:1.42,dye:[.25,.04,.08],haze:[.06,.42,0],phase:-.36};

// Unpolarized power, evaluated separately for each straight solar
// crossing and for the refracted viewing ray.
function fresnelPass(a,b,cosine){
  const sin2=(a/b)**2*(1-cosine*cosine);
  if(sin2>=1)return 0;
  const out=Math.sqrt(1-sin2);
  const s=(a*cosine-b*out)/(a*cosine+b*out);
  const p=(a*out-b*cosine)/(a*out+b*cosine);
  return 1-(s*s+p*p)/2;
}

const phi=x=>x===0?1:-Math.expm1(-x)/x;
// In normalized distance u along one region the integrand is
// exp(-a*u - b*(1-u)), or exp(-(a+b)*u) for light from the front.
// Integrate analytically. With N midpoints, solar attenuation is held
// constant inside each bin. The resulting geometric series has ratio
// exp(-q/N), so no sample loop or ray intersection is needed here.
function factor(a,b,reverse,steps){
  const q=reverse?a+b:a-b;
  const exact=Math.exp(reverse?0:-b)*phi(q);
  if(!steps)return exact;
  return exact*Math.exp((reverse?-b:b)/(2*steps))*phi(a/steps)/phi(q/steps);
}

function reference(x,y,p,steps){
  const u=(x-159.5)/450,v=(89.5-y)/450,inv=1/Math.hypot(u,v,1);
  const tx=u*inv,ty=v*inv,sign=p.reverse?-1:1;
  // Tangential optical momentum stays constant through parallel faces.
  const cos=n=>Math.sqrt(1-(tx*tx+ty*ty)/(n*n));
  const regions=p.nested?[p,core,p]:[p];
  const thickness=i=>p.thickness*(p.nested?(i===1 ? .5 : .25):1);
  const dark=p.block===1||(p.block===2&&v>0);
  return p.target.map((radiance,k)=>{
    const loss=i=>regions[i].dye[k]+regions[i].haze[k];
    let power=1,light=0,previous=1;
    for(const [i,m] of regions.entries()){
      power*=fresnelPass(previous,m.index,cos(previous));
      const dz=cos(m.index),length=thickness(i)/dz;
      const a=loss(i)*length,b=loss(i)*thickness(i)/.8;
      // Starting from the sun-facing side, include all further regions
      // and every interface up to air. Solar visibility stays straight.
      let sun=dark?0:p.daylight[k]/4;
      for(let j=i;regions[j];j+=sign){
        const next=j+sign;
        sun*=fresnelPass(regions[j].index,regions[next]?.index??1,.8);
        if(regions[next])sun*=Math.exp(-loss(next)*thickness(next)/.8);
      }
      const g=m.phase,h=Math.max(-.999,Math.min(.999,1.55*g-.55*g**3));
      const mu=.6*tx/m.index+sign*.8*dz;
      const gain=(1-h*h)/Math.max(.001,1-h*mu)**2;
      light+=power*sun*gain*m.haze[k]*length*factor(a,b,p.reverse,steps);
      power*=Math.exp(-a);
      previous=m.index;
    }
    return light+power*fresnelPass(previous,1,cos(previous))*radiance;
  });
}

async function measure(t,page,steps,label,patch={}){
  const p={...base,...patch};
  await page.ev('wl.io.write('+JSON.stringify(p)+');wl.step(1)');
  const frame=await linearFrame(page,rect);
  assert.deepEqual(await page.ev('[wl.world.cinema.stats.rayTriangles,wl.renderScale,wl.lost,wl.trap,wl.renderer.errors]'),
    [16+(p.nested?12:0)+(p.block?2:0),1,0,null,[]]);
  checkLinear(t,frame,(x,y)=>reference(x,y,p,steps),{steps,label},channels);
  return frame.hdr;
}

test('07.03 sunlight respects scattering, extinction, phase, solid transitions and occlusion',async t=>{
  const run=await harness(t),steps=8;
  await run({source:scene(steps)},async page=>{
    await page.settle();
    const compare=(label,patch)=>measure(t,page,steps,label,patch);
    const initial=await compare('isotropic');
    await compare('clear',{haze:black,dye:black});
    await compare('absorption only',{haze:black});
    await compare('scattering only',{dye:black,target:black});
    await compare('zero extinction channel',{haze:[.12,0,.22],dye:[0,0,.11]});
    await compare('small optical depth',{thickness:.02,target:black});
    await compare('thin',{thickness:.35});
    await compare('thick',{thickness:6});
    await compare('forward',{phase:.48});
    await compare('backward',{phase:-.48});
    await compare('light through front',{reverse:true,phase:-.44});
    const off=await compare('sun off',{daylight:black});
    const blocked=await compare('sun occluded',{block:1});
    assert.deepEqual(blocked,off);
    const half=await compare('upper half in shadow',{block:2});
    const middle=channels/2;
    assert.deepEqual(half.slice(0,middle),off.slice(0,middle));
    assert.deepEqual(half.slice(middle),initial.slice(middle));
    assert.ok(initial.some((c,i)=>c-off[i]>.08));
    const tir=await compare('solar total internal reflection',{index:1.8,target:black});
    assert.ok(tir.every(c=>c===0));
    await compare('shell core shell',{nested:true,phase:.3});
    await compare('clear shell with scattering core',{nested:true,haze:black,dye:black});
    await compare('nested front illumination',{nested:true,reverse:true,phase:-.4});
    await compare('nested in shadow',{nested:true,block:1});
    const restored=await compare('remove core and restore shell');
    assert.deepEqual(restored,initial);
  });
});

test('07.03 increasing the sunlight steps converges to the continuous single-scattering integral',async t=>{
  const run=await harness(t);
  const spec={...base,target:black,thickness:6,reverse:true};
  const exact=[];
  for(let y=rect[1];y<rect[3];y++)for(let x=rect[0];x<rect[2];x++)exact.push(...reference(x,y,spec,0));
  const errors=[];
  for(const steps of [1,4,16,32]){
    await run({source:scene(steps)},async page=>{
      await page.settle();
      const hdr=await measure(t,page,steps,'convergence',spec);
      errors.push(hdr.reduce((s,c,i)=>s+Math.abs(c-exact[i]),0)/channels);
    });
  }
  t.diagnostic(JSON.stringify({steps:[1,4,16,32],continuousMeanAbs:errors}));
  assert.ok(errors[0]>.01&&errors[1]<errors[0]/8&&errors[2]<errors[1]/5&&errors[3]<errors[2]*.65&&errors[3]<.00025);
});
