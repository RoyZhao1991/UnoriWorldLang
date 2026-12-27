// Camera sees only the reflector. Both emitters are behind its eye.
use s from "std/stock"
program "07.03 · Off-camera meshes" {tick_rate:60hz}
cinema {reflection:1.0,rayTriangles:128}
input shift:f32=0.0
input gain:f32=1.0
input turn:f32=0.0
input enabled:bool=true
input animate:bool=true
state phase:f32=0.0
on tick(dt){if animate{phase+=dt}}
material Mirror {surface(f){
  return Surface{normal:f.normal,albedo:vec3(0.96),metal:1.0,rough:0.05}
}}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.0,1.0))
  let hot=vec3(1.0,0.13,0.018)
  place s.Block with s.Lamp at transform(vec3(0.0,0.0,5.0),NO_ROTATION,vec3(2.2,1.5,0.2)) tint vec4(hot,1.0) radiance hot
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let blue=vec3(0.015,0.35,2.1)*gain
  let pose=transform(vec3(shift+sin(phase)*1.7,0.0,3.0),axis_angle(vec3(0.0,0.0,1.0),turn+phase*0.6),vec3(0.36,1.0,0.23))
  if enabled{draw s.Pipe with s.Lamp at pose tint vec4(blue,1.0) radiance blue}
}
