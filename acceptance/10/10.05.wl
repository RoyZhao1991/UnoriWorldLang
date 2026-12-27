// No clocks, random numbers, atomics or device measurements in the state.
// The same integer cells drive both the public checks and the visible mesh.
use s from "std/stock"
program "10.05 · Independent replay" {tick_rate:60hz,frame_ms:16.667}
universe {adaptive:false}
const N:i32=576
const PERIOD:i32=65521
state position:[i32;N]=[0;N]
state speed:[i32;N]=[0;N]
output steps:i32=0
output total:i32=0
output weighted:i32=0
output velocity:i32=0
fn collect(i:i32){
  total+=position[i]
  weighted=(weighted+(i+1)*position[i])%10000019
  velocity+=speed[i]
}
fn rewind(){
  steps=0
  total=0
  weighted=0
  velocity=0
  for i in 0..N{
    position[i]=(i*7919+113)%PERIOD
    speed[i]=(i*101+37)%997
    collect(i)
  }
}
on start{rewind()}
on key "KeyR" down{rewind()}
on tick(_dt){
  steps+=1
  total=0
  weighted=0
  velocity=0
  for i in 0..N{
    position[i]=(position[i]+speed[i])%PERIOD
    speed[i]=(speed[i]+1+i%13)%PERIOD
    collect(i)
  }
}
material Tile {surface(f){
  return Surface{normal:f.normal,albedo:f.tint.xyz,rough:0.36,metal:0.14}
}}
sky(d){return mix(#09142a,#30678a,0.5+0.5*d.y)}
on view(_a){
  camera{eye:vec3(0.0,3.75,4.25),look:vec3(0.0,0.25,0.0),fov:0.83}
  sun{dir:vec3(-0.45,0.83,0.52),color:vec3(2.4,2.25,2.1),ambient:0.9,shadow_range:14.0}
  grade{bloom:0.0,vignette:0.0}
  for i in 0..N{
    let x=(f32(i%32)-15.5)*0.1875
    let z=(f32(i/32)-8.5)*0.1875
    let value=f32(abs(position[i]*2-65520))/65536.0
    let h=0.0625+0.25*value
    let c=mix(#1b577c,#ffd480,value)
    draw s.Block with Tile at transform(vec3(x,h,z),NO_ROTATION,vec3(0.0859375,h,0.0859375)) tint vec4(c,1.0)
  }
}
