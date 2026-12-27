use r from "std/rigcam"
use s from "std/stock"
program "06.05 · Sweep and boom" {tick_rate:120hz}
const wall:r.Ball=r.Ball{center:vec3(0.0,0.0,3.0),radius:0.9}
state eye:vec3=vec3(-2.8,0.0,5.0)
state wish:vec3=vec3(-2.8,0.0,5.0)
state contact:vec3=vec3(0.0)
state n:i32=0
on start{contact=r.sweep(vec3(0.0,0.0,30.0),vec3(0.0,0.0,-90.0),wall,0.2)}
on tick(_dt){
  n=(n+1)%720
  wish=vec3(-2.8*cos(TAU*f32(n)/720.0),0.0,5.0)
  eye=r.avoid(eye,wish,vec3(0.0),wall,0.2)
}
world {
  place s.Block with s.Lamp at Transform{scale:vec3(0.36)} tint vec4(#42efea,1.0)
  place s.Block with s.Brushed at Transform{pos:wall.center,scale:vec3(0.5)} tint vec4(#a34e30,1.0)
}
on view(_a){
  camera{eye:eye,look:vec3(0.0),near:0.03}
  sun{dir:vec3(0.4,0.8,0.6)}
}
