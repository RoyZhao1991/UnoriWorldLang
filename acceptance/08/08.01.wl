// Camera translates parallel to a stationary test card. At 384 x 216,
// vertical FOV 90 degrees and depth 5.4, each tick is 16 pixels.
use s from "std/stock"
program "08.01 Camera shutter" {tick_rate:60hz}
cinema {shutter:1.0,taa:0.0}
world {
  place s.Block with s.Lamp at Transform{pos:vec3(0.0,0.0,-0.01),scale:vec3(1.0,1.3,0.01)} tint vec4(1.0)
}
sky(_d){return vec3(0.0)}
state phase:i32=0
on tick(_dt){phase=(phase+1)%24}
on view(_a){
  let x=0.8*(6.0-abs(f32((phase+6)%24)-12.0))
  camera{eye:vec3(x,0.0,5.4),look:vec3(x,0.0,0.0),fov:90deg}
  grade{exposure:1.0,bloom:0.0,vignette:0.0}
}
