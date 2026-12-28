import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const full=[0,0,320,180];
const write=(p,values)=>p.ev('wl.io.write('+JSON.stringify(values)+');wl.step(1)');
const enclosed=`use s from "std/stock"
program "Internal field" {tick_rate:60hz}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,
  rayOriginSolids:2,rayMediumDepth:2,curve:"linear",rayTriangles:28}
input inner:f32=0.25
input outer:f32=0.75
material Mirror {surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}}
material Cell medium two_sided {
  surface(f){return Medium{normal:f.normal,boundary:true,ior:1.0,absorption:f.tint.xyz,coverage:f.tint.w}}
}
material Signal {
  surface(f){return Surface{normal:f.normal,glow:vec3(0.875,0.75,0.625),unlit:true,albedo:vec3(0.0)}}
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))
  place s.Panel with Signal at transform(vec3(0.0,0.0,12.0),yaw(180deg),vec3(34.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  draw s.Block with Cell at transform(vec3(0.0),NO_ROTATION,vec3(12.0,11.0,7.0)) tint vec4(0.08,0.31,0.15,outer)
  draw s.Block with Cell at transform(vec3(0.0),NO_ROTATION,vec3(9.0,8.0,4.0)) tint vec4(0.42,0.025,0.14,inner)
}`;

test('07.03 view-side containment is classified per coverage rank before smooth and rough transport',async t=>{
  const run=await harness(t);
  for(const lanes of [0,3]){
    const source=lanes?enclosed.replace('rayTriangles:28','rayTriangles:28,rayRoughSamples:3'):enclosed;
    await run({source},async p=>{
      for(const [inner,outer] of [[.25,.75],[.75,.25],[.5,.5],[0,1],[0,0],[1,0]]){
        await write(p,{inner,outer});
        const frame=await linearFrame(p,full);
        checkLinear(t,frame,(x,y)=>{
          const distance=Math.hypot(1,(x-159.5)/180,(y-89.5)/180);
          return [.875,.75,.625].map((c,k)=>{
            let total=0;
            for(let rank=0;rank<4;rank++){
              const inside=rank<4*inner;
              const a=inside?3.996*[.42,.025,.14][k]:0;
              const b=rank<4*outer?(inside?3:6.996)*[.08,.31,.15][k]:0;
              total+=.25*c*Math.exp(-distance*(a+b));
            }
            return total;
          });
        },{inner,outer,lanes,hash:hash(frame.rgba)},172800);
      }
    });
  }
});

const lit=readFileSync(new URL('../acceptance/07/lighting-reflection.wl',import.meta.url),'utf8');
function scene(closed){
  return lit.replace('cinema {','cinema {rayMedia:true,reflectionLayers:4,'+(closed?'rayMediumDepth:1,':''))
    .replace('material Sheet {',`input eyeMask:f32=0.0
input shadowMask:f32=0.0
material Filter medium ${closed?'two_sided ':''}{
  surface(f){
    let a=if f.world.z>=4.5 {f.tint.w} else {1.0-f.tint.w}
    return Medium{normal:f.normal,ior:1.0,absorption:vec3(2.0,0.5,0.05),coverage:a,${closed?'boundary:true':'thickness:0.13'}}
  }
}
material Film medium {
  surface(f){return Medium{normal:f.normal,ior:1.0,thickness:0.25,absorption:vec3(0.5,2.0,0.3),coverage:f.tint.w}}
}
material Sheet {`)
    .replace('  if block {',`  draw s.Panel with Film at transform(vec3(0.0,0.0,3.0),yaw(180deg),vec3(0.6)) tint vec4(eyeMask)
  if block {`)
    .replace('s.Block with s.Lamp',`s.${closed?'Block':'Panel'} with Filter`)
    .replace('vec3(0.25)) tint vec4(0.0)','vec3(0.32,0.34,0.065)) tint vec4(shadowMask)');
}
test('07.03 correlated glass on view and light paths changes RGB without averaging independent masks',async t=>{
  const run=await harness(t);
  for(const closed of [false,true])await run({source:scene(closed)},async p=>{
    for(const light of ['sun','local','spot']){
      async function measure(block,eyeMask,shadowMask){
        await write(p,{block,eyeMask,shadowMask,cone:light==='spot',sunlight:light==='sun'?.5:0,intensity:light==='sun'?0:1});
        return linearFrame(p,[156,86,164,94]);
      }
      const clear=await measure(false,0,0);
      assert.ok(Math.min(...clear.hdr)>.001);
      for(const [eyeMask,shadowMask] of [[0,0],[.5,.5],[.75,.25],[.25,.75],[0,1],[1,1]]){
        const f=await measure(true,eyeMask,shadowMask);
        checkLinear(t,f,(x,y)=>{
          const u=(x-159.5)/180,v=(89.5-y)/180;
          const travel=.25*Math.hypot(u,v,1);
          const width=.13*(light==='sun'?Math.SQRT2:Math.hypot(1-6.996*u,6.996*v,1));
          return [0,1,2].map(k=>{
            const c=clear.hdr[((y-86)*8+x-156)*3+k];
            let gain=0;
            for(let r=0;r<4;r++){
              const a=r<4*eyeMask?travel*[.5,2,.3][k]:0;
              const b=r<4*shadowMask?width*[2,.5,.05][k]:0;
              gain+=.25*Math.exp(-a-b);
            }
            return c*gain;
          });
        },{closed,light,eyeMask,shadowMask,hash:hash(f.rgba)},192);
      }
    }
  });
});
