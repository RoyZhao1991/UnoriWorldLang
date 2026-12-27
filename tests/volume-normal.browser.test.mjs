import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

// A closed nine-sided cylinder. The side vertices have exact radial
// shading normals, while each planar cap has its own outward normals.
// Reflection across a world axis reverses winding but keeps the solid.
const source=`use s from "std/stock"
program "07.03 · Smooth glass silhouette" {aspect:1.7777778,tick_rate:60hz}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
        reflectionBounces:1,reflectionLayers:2,rayTriangles:40,curve:"linear"}
input flipX:bool=false
input flipZ:bool=false
input thickness:f32=1.0
const N:i32=9
mesh Cylinder {
  let up=vec3(0.0,1.0,0.0)
  let bottom=vert_full(-up,-up,vec2(0.0))
  let top=vert_full(up,up,vec2(0.0))
  for i in 0..N {
    let angle=TAU*f32(i)/f32(N)-30deg
    let n=vec3(cos(angle),0.0,sin(angle))
    let p=2.0*n
    vert_full(p-up,n,vec2(0.0))
    vert_full(p+up,n,vec2(0.0))
    vert_full(p-up,-up,vec2(0.0))
    vert_full(p+up,up,vec2(0.0))
  }
  for i in 0..N {
    let a=top+1+4*i
    let b=top+1+4*((i+1)%N)
    quad(a,a+1,b+1,b)
    tri(bottom,a+2,b+2)
    tri(top,b+3,a+3)
  }
}
material Glass medium two_sided {
  surface(f){
    return Medium{normal:f.normal,boundary:true,ior:1.0,rough:0.0,absorption:vec3(1.1,0.33,0.09)}
  }
}
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.04}}
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at Transform{}
  place s.Panel with s.Lamp at transform(vec3(0.0,0.0,13.0),yaw(180deg),vec3(1.0)) radiance vec3(0.82,0.61,0.43)
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.006666642}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let sx=if flipX {-1.0} else {1.0}
  let sz=if flipZ {-1.0} else {1.0}
  draw Cylinder with Glass at transform(vec3(-1.9*sx,0.0,8.0),NO_ROTATION,vec3(sx,1.0,sz*thickness))
}`;

// Clip the unfolded eye ray against nine half planes. The apothem is
// 2 cos(20°). Neither the triangles nor their shading normals are used
// for the chord. t is world Z relative to the cylinder axis at Z=8.
function columns(flipX,flipZ,thickness){
  const sx=flipX?-1:1,sz=flipZ?-thickness:thickness;
  const span=2*Math.cos(Math.PI/9);
  let reversed=0;
  const result=Array.from({length:320},(_,x)=>{
    const u=sx*(x-159.5)/27000;
    const origin=1.9+9.996*u;
    let start=-Infinity,end=Infinity;
    for(let i=0;i<9;i++){
      const angle=(40*i-10)*Math.PI/180;
      const nx=Math.cos(angle),nz=Math.sin(angle);
      const rate=nx*u+nz/sz,limit=span-nx*origin;
      if(rate<0)start=Math.max(start,limit/rate);
      else if(rate>0)end=Math.min(end,limit/rate);
      else assert.ok(limit>0);
    }
    assert.ok(start<end&&start>-2&&end<2);
    // Radial interpolation is proportional to local (X,0,Z). Check
    // that a substantial part of the frame really would misclassify a
    // crossing if its smooth normal were used to determine inside/outside.
    const facing=t=>(origin+t*u)*u+t;
    if(thickness===1&&(facing(start)>0||facing(end)<0))reversed++;
    return {u,dz:end-start};
  });
  if(thickness===1)assert.ok(reversed>100&&reversed<220,'expected both grazing and ordinary crossings');
  return result;
}

test('07.03 smooth cylinder normals preserve entry and exit near tangency under negative scale',async t=>{
  const run=await harness(t);
  await run({source},async p=>{
    for(const thickness of [1,.1])for(const [flipX,flipZ] of [[false,false],[true,false],[false,true]]){
      const settings={flipX,flipZ,thickness},chords=columns(flipX,flipZ,thickness);
      await p.ev('wl.io.write('+JSON.stringify(settings)+');wl.step(1)');
      const frame=await linearFrame(p,[0,0,320,180]);
      assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),40);
      assert.equal(await p.ev('wl.renderer.errors.length'),0);
      checkLinear(t,frame,(x,y)=>{
        const {u,dz}=chords[x],v=(89.5-y)/27000;
        // The full image stays clear of both end caps. Equal indices
        // leave only exponential attenuation over the actual chord.
        assert.ok(12*Math.abs(v)<1);
        const distance=dz*Math.hypot(1,u,v);
        return [.82*Math.exp(-1.1*distance),.61*Math.exp(-.33*distance),.43*Math.exp(-.09*distance)];
      },settings,320*180*3);
    }
  });
});
