import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

// At large coordinates the positive rounding error in the first hit
// distance can exceed the fixed outgoing bias. A repeat hit on the dark
// fold then hides the luminous sheet. The near and far scenes subtend
// the same angles except for the fixed two-unit eye offset.
const scene=`use s from "std/stock"
cinema {reflection:1.0,reflectionBounces:2,rayMaterials:true,rayTriangles:6,curve:"linear"}
input depth:f32=8192.0
input side:f32=1.0
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.05}}
}
material Signal {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(0.25,0.5,0.75),unlit:true}}
}
sky(_d){return vec3(0.0)}
world{place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(1.6,1.0,1.0))}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.37069590}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  draw s.Panel with Mirror at transform(vec3(0.0,0.0,depth),yaw(side*130deg),vec3(0.9*depth,0.6*depth,1.0))
  draw s.Panel with Signal at transform(vec3(side*0.6*depth,0.0,1.1*depth),yaw(side*(-90deg)),vec3(0.92*depth,0.6*depth,1.0))
}`;
const rect=[88,45,232,135];
const color=[.25,.5,.75];
const pixels=(rect[2]-rect[0])*(rect[3]-rect[1]);

// The two mirrors are ideal. Prove in double precision that every probe
// belongs to the interior of both finite panels. The outgoing line cannot
// cross the same plane again. No triangle data or renderer helpers are used.
function coverage(depth,side){
  const angle=side*130*Math.PI/180,nx=Math.sin(angle),nz=Math.cos(angle);
  let margin=Infinity;
  for(let y=rect[1];y<rect[3];y++)for(let x=rect[0];x<rect[2];x++){
    const u=(x-159.5)/480,v=(89.5-y)/480;
    // Virtual eye after reflection at z=0 including the .004 primary bias.
    const dot=nx*u+nz,t=(depth+1.996)*nz/dot;
    const px=t*u,py=t*v,pz=t-1.996;
    const dx=u-2*dot*nx,dz=1-2*dot*nz;
    const step=(side*.6*depth-px)/dx;
    assert.ok(t>2&&step>0&&side*dx>0&&side*px<.6*depth);
    const transverse=px*nz-(pz-depth)*nx;
    margin=Math.min(margin,.45-Math.abs(transverse)/depth,.3-Math.abs(py)/depth,
      .46-Math.abs(pz+step*dz-1.1*depth)/depth,.3-Math.abs(py+step*v)/depth);
  }
  assert.ok(margin>.01,'target or mirror edge in test area: '+margin);
  return margin;
}

for(const layers of [false,true])
test('07.03 a distant tilted mirror never re-hits itself on the second segment, layers='+layers,async t=>{
  const run=await harness(t);
  const source=layers?scene.replace('rayTriangles:6','rayTriangles:6,reflectionLayers:1'):scene;
  await run({source},async p=>{
    const samples=[];
    for(const depth of [16,8192,16384,32768])for(const side of [1,-1]){
      const margin=coverage(depth,side);
      await p.ev('wl.io.write('+JSON.stringify({depth,side})+');wl.step(1)');
      const frame=await linearFrame(p,rect);
      assert.deepEqual(await p.ev('[wl.stats().views[0].instances,wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),[1,6,[]]);
      let dark=0;
      for(let i=0;i<frame.hdr.length;i+=3)if(frame.hdr[i]<.125)dark++;
      t.diagnostic(JSON.stringify({layers,depth,side,dark,pixels,margin}));
      samples.push({frame,depth,side,dark});
    }
    for(const {frame,depth,side,dark} of samples){
      checkLinear(t,frame,()=>color,{layers,depth,side},pixels*3);
      assert.equal(dark,0);
    }
  });
});
