use r from "std/rigcam"
use m from "std/motion"
use s from "std/stock"
program "06.02 · Predictive tracking" {tick_rate:120hz}
const arm:vec3=vec3(0.0,1.2,5.0)
state t:f32=0.0
state target:m.Point=m.Point{pos:vec3(0.0),velocity:vec3(4.0,0.0,0.0)}
state ahead:m.Point=m.Point{pos:vec3(0.5,0.0,0.0)}
state eye:m.Point=m.Point{pos:arm}
on tick(dt){
  t+=dt
  target=m.Point{pos:vec3(4.0*sin(t),0.0,0.0),velocity:vec3(4.0*cos(t),0.0,0.0)}
  ahead=r.predict(target,-target.pos,0.125)
  eye=r.follow(eye,ahead,arm,12.0,dt)
}
on view(_a){
  camera{eye:eye.pos,look:ahead.pos}
  draw s.Block with s.Brushed at Transform{pos:target.pos,scale:vec3(0.5)} tint vec4(#119e9f,1.0)
  draw s.Block with s.Lamp at Transform{pos:ahead.pos+vec3(0.0,0.9,0.0),scale:vec3(0.075)} tint vec4(#eab753,1.0)
  sun{dir:vec3(0.4,0.8,0.6)}
}
