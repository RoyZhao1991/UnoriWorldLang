use r from "std/rigcam"
use m from "std/motion"
use x from "std/change"
use s from "std/stock"
program "06.04 · Inertial rail handoff" {tick_rate:120hz}
const start:x.Jet=x.Jet{pos:vec3(-2.0,0.0,0.0)}
const end:x.Jet=x.Jet{pos:vec3(2.0,0.0,0.0)}
const arm:vec3=vec3(0.0,1.0,5.0)
state n:i32=0
state target:x.Jet=start
state eye:m.Point=m.Point{pos:vec3(-2.0,1.0,5.0)}
on tick(dt){
  n=(n+1)%960
  if n<=480{target=x.track(start,end,f32(n)/120.0,2.0)}
  else {target=x.track(end,start,f32(n-480)/120.0,2.0)}
  eye=r.follow(eye,m.Point{pos:target.pos,velocity:target.velocity},arm,8.0,dt)
}
on view(_a){
  camera{eye:eye.pos,look:target.pos}
  draw s.Block with s.Brushed at Transform{pos:target.pos,scale:vec3(0.45)} tint vec4(#5b6fa8,1.0)
  for i in 0..13{
    draw s.Block with s.Lamp at Transform{pos:vec3(f32(i-6)*0.5,-0.62,0.0),scale:vec3(0.05)} tint vec4(#62cee8,1.0)
  }
  sun{dir:vec3(0.4,0.8,0.6)}
}
