// Twelve one-stop steps before display mapping and a chromatic control.
use s from "std/stock"
program "08.06 Exposure ladder" {tick_rate:60hz}
cinema {exposure:-1.0,contrast:1.0,saturation:1.0}
world {
  for i in 0..12 {
    let v=pow(2.0,f32(i)-7.0)
    let x=(f32(i)-5.5)*1.5
    place s.Block with s.Lamp at Transform{pos:vec3(x,1.3,-0.01),scale:vec3(0.65,1.3,0.01)} tint vec4(v,v,v,1.0)
    place s.Block with s.Lamp at Transform{pos:vec3(x,-1.3,-0.01),scale:vec3(0.65,1.3,0.01)} tint vec4(v,0.4*v,0.1*v,1.0)
  }
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,5.4),look:vec3(0.0),fov:90deg}
  grade{exposure:1.0,bloom:0.0,vignette:0.0}
}
