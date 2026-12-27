use r from "std/rigcam"
use s from "std/stock"
program "06.01 · Arc-length rail" {tick_rate:120hz}
const a:vec3=vec3(-5.0,3.0,-8.0)
const b:vec3=vec3(-3.0,-1.0,5.0)
const c:vec3=vec3(4.0,2.0,3.0)
const d:vec3=vec3(7.0,-6.0,-4.0)
state railLength:f32=0.0
state n:i32=0
state eye:vec3=b
on start{railLength=r.distanceAlong(a,b,c,d)}
on tick(_dt){
  n=(n+1)%960
  eye=r.path(a,b,c,d,f32(min(n,960-n))/480.0)
}
world {
  for i in 0..7{
    place s.Block with s.Brushed at Transform{pos:vec3(f32(i-3)*0.56,0.0,0.0),scale:vec3(0.2,0.25+0.1*f32(i),0.2)} tint vec4(#2f81ca,1.0)
  }
}
on view(_a){
  camera{eye:eye,look:vec3(0.0)}
  sun{dir:vec3(0.4,0.8,0.6),color:vec3(1.8)}
}
