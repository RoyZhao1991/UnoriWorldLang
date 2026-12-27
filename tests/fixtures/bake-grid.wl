use f from "std/form"
program "Procedural grid" {tick_rate:60hz}
input seconds:f32=0.0
uniform timeNow:f32=0.0
mesh Cell {f.box(vec3(0.0),vec3(1.0),NO_ROTATION);displaced(0.625,0.001)}
material Chroma display {
 displace(v){return vec3(0.0,v.local.y*0.0390625*sin(timeNow+v.tint.x*0.5+v.tint.y*0.5),0.0)}
 varying(v){
   let key=floor(v.tint.x*2.0)+2.0*floor(v.tint.y*2.0)+floor(timeNow*24.0)
   let low=fract(key*0.5)*2.0
   let high=floor(fract(key*0.25)*2.0)
   let r=1.0-low
   return vec4(r,1.0-high*r,abs(low-high),1.0)
 }
 surface(f){return Surface{albedo:f.attr.xyz,normal:f.normal}}
}
world {
 for i in 0..61440{
   let x=(f32(i%320)-159.5)*0.25
   let y=(f32(i/320)-95.5)*0.25
   place Cell with Chroma at Transform{pos:vec3(x,y,0.0),scale:vec3(0.09375,0.0625,0.0625)} tint vec4(x,y,0.0,1.0)
 }
}
on view(_a){
 timeNow=seconds
 camera{eye:vec3(0.0,0.0,50.0),look:vec3(0.0),near:0.1,range:100.0,fov:0.927295218}
}