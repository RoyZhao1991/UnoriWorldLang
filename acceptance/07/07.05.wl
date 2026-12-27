use s from "std/stock"
use layers from "std/layers"
program "07.05 · 吸收与折射" {tick_rate:60hz}
input thickness:f32=0.36
input index:f32=1.5
input showGlass:bool=true
uniform path:f32=0.36
uniform iorValue:f32=1.5
material Card {surface(f){
  let level=if f.world.x<0.0{0.055}else{0.8}
  return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(level),unlit:true}
}}
material Plate medium {surface(_f){
  // A zero cap traces to the background. Set zero extinction for the neutral control.
  let pass=if path>0.0{vec3(0.24,0.54,0.92)}else{vec3(1.0)}
  return layers.glass(normalize(vec3(0.65,0.0,1.0)),iorValue,0.0,pass,1.0,path)
}}
world{
  place s.Panel with Card at transform(vec3(0.0,0.0,-1.0),NO_ROTATION,vec3(8.0))
  place s.Panel with s.Lamp at transform(vec3(0.56,0.0,0.3),NO_ROTATION,vec3(0.2)) tint vec4(0.9,0.0,0.0,1.0)
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  path=thickness
  iorValue=index
  if showGlass{draw s.Panel with Plate at transform(vec3(0.0),NO_ROTATION,vec3(5.0))}
}
