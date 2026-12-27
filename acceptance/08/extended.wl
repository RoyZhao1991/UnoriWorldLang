// Neutral reference whites above and below 1, plus a primary red strip.
use s from "std/stock"
program "08.06 Extended output" {tick_rate:60hz}
cinema {gamut:"display-p3",headroom:4.0,curve:"linear",exposure:0.0}
world {
  for i in 0..5 {
    let x=2.0*f32(i)-4.0
    let v=pow(2.0,f32(i)-2.0)
    place s.Block with s.Lamp at Transform{pos:vec3(x,0.9,-0.01),scale:vec3(0.94,0.85,0.01)} tint vec4(v,v,v,1.0)
    place s.Block with s.Lamp at Transform{pos:vec3(x,-0.9,-0.01),scale:vec3(0.94,0.85,0.01)} tint vec4(v,0.0,0.0,1.0)
  }
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0),fov:90deg}
  grade{exposure:1.0,bloom:0.0,vignette:0.0}
}
