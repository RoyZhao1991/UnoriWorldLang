// Each card projects to the same size at 384 x 216. The signed circles
// of confusion are -12, 0 and +12 pixels at depths 3.6, 5.4 and 10.8.
use s from "std/stock"
program "08.03 Focus and aperture" {tick_rate:60hz}
cinema {focus:5.4,aperture:24.0}
material Target {
  surface(f){
    let p=vec2(f.local.x*58.0,f.local.y*78.0)
    let dotLight=length(p)<2.5
    let edge=p.y>34.0 && p.y<65.0 && p.x>0.0
    let color=if p.y< -30.0{vec3(0.0,0.0,1.0)}else{if dotLight{vec3(4.0)}else{if edge{vec3(1.0)}else{vec3(0.0)}}}
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:color}
  }
}
world {
  place s.Block with Target at Transform{pos:vec3(-4.2666667,0.0,1.79),scale:vec3(1.9333333,2.6,0.01)}
  place s.Block with Target at Transform{pos:vec3(0.0,0.0,-0.01),scale:vec3(2.9,3.9,0.01)}
  place s.Block with Target at Transform{pos:vec3(12.8,0.0,-5.41),scale:vec3(5.8,7.8,0.01)}
  // A red in-focus occluder covers a blue portion of the far card.
  place s.Block with s.Lamp at Transform{pos:vec3(6.4,-2.65,-0.01),scale:vec3(0.8,0.6,0.01)} tint vec4(1.0,0.0,0.0,1.0)
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,5.4),look:vec3(0.0),fov:90deg}
  grade{exposure:1.0,bloom:0.0,vignette:0.0}
}
