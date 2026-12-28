import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

// The deep plate has no extinction, but still blocks the card. The
// mirror sees its holes through a medium with independent coverage.
const scene=closed=>`use s from "std/stock"
program "Deep water behind glass" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:${closed?'3,rayMediumDepth:1':'2'},
  rayTriangles:18,curve:"linear"}
input glass:f32=0.5
input water:f32=0.25
material Mirror {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.0}}}
material Filter medium two_sided {
  surface(f){return Medium{normal:f.normal,ior:1.0,rough:0.0,absorption:vec3(0.25,0.75,1.5),
    ${closed?'boundary:true':'thickness:1.0'},coverage:f.tint.x}}
}
material Sea medium deep {
  surface(f){return Medium{normal:f.normal,ior:1.0,coverage:f.tint.x}}
}
material Light {surface(f){return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:vec3(0.75,0.5,0.375)}}}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let face=quat(0.0,1.0,0.0,0.0)
  let size=vec3(16.0,12.0,1.0)
  draw s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))
  draw s.${closed?'Block':'Panel'} with Filter at transform(vec3(0.0,0.0,${closed?'3.504),NO_ROTATION,vec3(9.0,6.0,0.5)':'3.004),face,size'}) tint vec4(glass)
  draw s.Panel with Sea at transform(vec3(0.0,0.0,${closed?'4.504':'4.004'}),face,size) tint vec4(water)
  draw s.Panel with Light at transform(vec3(0.0,0.0,6.004),face,size)
}`;

test('07.03 a deep surface behind closed glass or in contact with a finite slab retains sample ownership',async t=>{
  const run=await harness(t),hashes=[];
  for(const closed of [false,true]){
    let i=0;
    await run({source:scene(closed)},async p=>{
      for(const [glass,water] of [[0,0],[.5,.25],[.25,.5],[.5,.5],[1,0],[1,.25],[0,1]]){
        await p.ev('wl.io.write('+JSON.stringify({glass,water})+');wl.step(1)');
        const f=await linearFrame(p,[0,0,320,180]);
        const hash=createHash('sha256').update(f.rgba).digest('hex');
        checkLinear(t,f,(x,y)=>{
          const distance=Math.hypot(1,(x-159.5)/180,(y-89.5)/180);
          return [.75,.5,.375].map((v,k)=>{
            const dyed=Math.max(0,glass-water),plain=1-Math.max(glass,water);
            return v*(plain+dyed*Math.exp(-distance*[.25,.75,1.5][k]));
          });
        },{closed,glass,water,hash},172800);
        if(!closed)hashes.push(hash);
        else if(water>=glass)assert.equal(hash,hashes[i]);
        i++;
      }
    });
  }
});
