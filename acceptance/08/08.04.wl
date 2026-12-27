// An off-center highlight and a dim card for spatial controls.
use s from "std/stock"
program "08.04 Glare and bloom" {tick_rate:60hz}
cinema {flare:0.75}
world {
  place s.Block with s.Lamp at Transform{pos:vec3(-4.8,0.0,-0.01),scale:vec3(0.2,0.2,0.01)} tint vec4(10.0,8.0,6.0,1.0)
  place s.Block with s.Lamp at Transform{pos:vec3(-4.8,2.7,-0.01),scale:vec3(0.2,0.2,0.01)} tint vec4(0.2,0.2,0.2,1.0)
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,5.4),look:vec3(0.0),fov:90deg}
  grade{exposure:1.0,bloom:0.18,vignette:0.0}
}
