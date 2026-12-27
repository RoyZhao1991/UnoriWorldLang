// A source behind the eye lights the front of a diffuse receiver.
use s from "std/stock"
program "07.02 · Hidden emitter" {tick_rate:60hz}
cinema {gi:1.0,rayTriangles:24}
input power:f32=3.0
input stop:bool=false
input offset:f32=0.0
input cameraX:f32=0.0
material Card {surface(f){return Surface{normal:f.normal,albedo:vec3(0.8),rough:1.0}}}
world{place s.Panel with Card at transform(vec3(0.0),NO_ROTATION,vec3(4.5,3.0,1.0))}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(cameraX,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let hot=power*vec3(1.0,0.11,0.01)
  draw s.Block with s.Lamp at transform(vec3(offset,0.0,4.5),NO_ROTATION,vec3(2.7,2.7,0.1)) tint vec4(hot,1.0) radiance hot
  if stop{
    draw s.Block with s.Lamp at transform(vec3(0.0,0.0,2.6),NO_ROTATION,vec3(3.0,3.0,0.1)) tint vec4(0.0) radiance vec3(0.0)
  }
}
