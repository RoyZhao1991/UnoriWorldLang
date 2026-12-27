use s from "std/form"
program "Dynamic tint" {tick_rate:60hz}
input phase:i32=0
uniform clock:f32=0.0
mesh Block {s.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Tile display {
  varying(v){
    let key=floor(v.tint.x*2.0)+2.0*floor(v.tint.y*2.0)+clock
    let low=fract(key*0.5)*2.0
    let high=floor(fract(key*0.25)*2.0)
    let r=1.0-low
    return vec4(r,1.0-high*r,abs(low-high),1.0)
  }
  surface(f){return Surface{albedo:f.attr.xyz,normal:f.normal}}
}
on view(_a){
  clock=f32(phase)
  camera{eye:vec3(0.0,0.0,12.5),look:vec3(0.0),near:0.1,range:100.0,fov:0.927295218}
  for i in 0..3840{
    let col=i%80
    let row=i/80
    let x=(f32(col)-39.5)*0.25
    let y=(f32(row)-23.5)*0.25
    let p=abs((col+phase)%22-11)
    let q=abs((row+phase)%26-13)
    let height=f32(6+(p+q)%9)/128.0
    draw Block with Tile at Transform{pos:vec3(x,y,0.0),scale:vec3(0.09375,height,0.0625)} tint vec4(x,y,0.0,1.0)
  }
}
