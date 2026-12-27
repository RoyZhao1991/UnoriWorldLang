// A fixed camera, two rigid cards moving oppositely and a stationary control.
// Ordering, topology, surfaces and dimensions remain fixed.
use s from "std/stock"
program "08.02 Object shutter" {tick_rate:60hz}
cinema {shutter:1.0,taa:0.0}
sky(_d){return vec3(0.0)}
state phase:i32=0
on tick(_dt){phase=(phase+1)%24}
on view(_a){
  camera{eye:vec3(0.0,0.0,5.4),look:vec3(0.0),fov:90deg}
  grade{exposure:1.0,bloom:0.0,vignette:0.0}
  let x=0.8*(6.0-abs(f32((phase+6)%24)-12.0))
  for i in 0..3 {
    let lane=1.0-f32(i)
    draw s.Block with s.Lamp at Transform{pos:vec3(lane*x,lane*2.7,-0.01),scale:vec3(1.0,0.65,0.01)} tint vec4(1.0)
  }
}
