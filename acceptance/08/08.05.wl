// A rigid target moves 6.25 px per tick at 384 x 216. The two rows carry
// 0.125 and 0.75 cycles per pixel, with a common luminance and amplitude.
use s from "std/stock"
program "08.05 Temporal stability" {tick_rate:60hz}
cinema {taa:0.9,shutter:0.0}
material Grating {
  surface(f){
    let rate=if f.local.y>0.0{0.125}else{0.75}
    let a=0.34+0.18*cos(2.0*PI*rate*64.0*f.local.x)
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(a)}
  }
}
sky(_d){return vec3(0.0)}
state phase:i32=0
on tick(_dt){phase=(phase+1)%64}
on view(_a){
  let x=5.0-abs(f32(phase)-32.0)*0.3125
  camera{eye:vec3(0.0,0.0,5.4),look:vec3(0.0),fov:90deg}
  draw s.Block with Grating at Transform{pos:vec3(x,0.0,-0.01),scale:vec3(3.2,3.0,0.01)}
  grade{exposure:1.0,bloom:0.0,vignette:0.0}
}
