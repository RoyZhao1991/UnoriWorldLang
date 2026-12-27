use s from "std/stock"
program "Grid" {tick_rate:60hz}
input seconds:f32=0.0
material White display {surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}}}
on view(_a){
 camera{eye:vec3(0.0,0.0,10.0),look:vec3(0.0),near:0.1,range:100.0,fov:0.927295218}
 for i in 0..3840{
   let x=(f32(i%80)-39.5)*0.2
   let y=(f32(i/80)-23.5)*0.2
   let h=0.1+0.066*sin(seconds+x*0.8+y*0.6)
   draw s.Block with White at Transform{pos:vec3(x,y,0.0),scale:vec3(0.077,h*0.5,0.05)}
 }
}
