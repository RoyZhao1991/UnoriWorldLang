// The lever is behind the eye. Only its image in the mirror is visible.
use s from "std/stock"
program "07.03 · Reflected hinge" {tick_rate:60hz}
cinema {reflection:1.0,rayMaterials:true,rayTriangles:32,curve:"linear"}

input animate:bool=true
input turn:f32=0.0
input bend:f32=0.0
input extend:f32=0.0
output applied:vec3=vec3(0.0)
state phase:f32=0.0
state joints:[vec3;2]=[vec3(0.0);2]
state lengthen:[f32;1]=[0.0;1]
mesh Hinge from "../../examples/imported/mesh2.wlrig" pose joints morph lengthen

on tick(dt){
  applied=vec3(turn,bend,extend)
  if animate{
    phase+=dt
    applied=vec3(0.72*sin(phase),0.83*sin(phase*2.0),0.5+0.5*sin(phase*1.6))
  }
  joints[0]=vec3(0.0,0.0,applied.x)
  joints[1]=vec3(applied.y,0.0,0.0)
  lengthen[0]=applied.z
}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.05,albedo:vec3(1.0)}}
}
material Paint {
  surface(f){
    let rgb=vec3(0.45+0.37*f.normal.y,0.11+0.5*f.local.y,0.95)
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:rgb,unlit:true}
  }
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(0.84,0.48,1.0))
  place Hinge with Paint at transform(vec3(0.0,-1.08,10.0),NO_ROTATION,vec3(1.25))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.221314442}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}
