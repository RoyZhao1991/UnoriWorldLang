// Two off-camera radiance proxies. The nearer sphere hides the box.
use s from "std/stock"
program "07.03 · 离屏反射代理" {tick_rate:60hz}
cinema {reflection:1.0}
input shift:f32=0.0
input sphere:bool=true
input box:bool=true
material Polished {surface(f){
  return Surface{normal:f.normal,albedo:vec3(0.95),metal:1.0,rough:0.1,scene_reflection:1.0}
}}
sky(_d){return vec3(0.0)}
world{place s.Panel with Polished at transform(vec3(0.0),NO_ROTATION,vec3(2.8,1.6,1.0))}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  if box{reflection_box(vec3(0.0,0.0,6.0),vec3(1.6,1.2,0.4),vec3(1.0,0.1,0.0))}
  if sphere{reflection_sphere(vec3(shift,0.0,3.0),0.48,vec3(0.0,0.25,2.0))}
}
