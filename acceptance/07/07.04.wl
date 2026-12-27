use s from "std/stock"
program "07.04 · 透明层重排" {tick_rate:60hz}
cinema {oit:true}
input reverse:bool=false
input layers:i32=3
material Sheet blend {surface(f){
  return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:f.tint.xyz,opacity:f.tint.w}
}}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}
  grade{bloom:0.0,vignette:0.0}
  let count=clamp(layers,1,3)
  for k in 0..count{
    let i=if reverse{count-1-k}else{k}
    let offset=f32(i-1)
    let c=if i==0{vec4(1.0,0.0,0.0,0.42)}else{if i==1{vec4(0.0,1.0,0.0,0.55)}else{vec4(0.0,0.0,1.0,0.48)}}
    draw s.Panel with Sheet at transform(vec3(offset*0.36,0.1*offset,0.14*offset),NO_ROTATION,vec3(1.3)) tint c
  }
}
