use e from "std/circuit"
use geo from "std/spatial"

network bridge(left:e.Cell,middle:e.Cell,right:e.Cell,ground:e.Bath,delta:f32,amps:f32){
  body middle,right,left
  environment ground
  advance delta
  retain left=0.0,middle=0.0,right=0.0
  inject left=amps
  probe supply(left,middle)
  probe out(middle,right)
  solve left,middle,right,supply,out
  publish normal=supply_info.normal,area=supply_info.area
}

input initial:vec3=vec3(0.0)
input replace:bool=false
input amps:f32=2.0
input gap:f32=0.0
input delta:f32=0.015625
input density:f32=4.0
input farads:vec3=vec3(1.0,2.0,0.5)
input shunts:vec3=vec3(0.0,0.0,0.25)
input reference:f32=0.0
output volts:vec3=vec3(0.0)
output low:vec3=vec3(0.0)
output current:vec2=vec2(0.0)
output normal:i32=0
output area:f32=0.0
output code:i32=0
output error:f32=0.0

fn capacitor(p:vec3,c:f32,g:f32)->e.Cell{
  return e.Cell{box:geo.Box{lo:p,hi:p+vec3(1.0)},farads:c,shunt:g}
}
on tick(dt){
  let a=capacitor(vec3(0.0),farads.x,shunts.x)
  let b=capacitor(vec3(1.0,gap,0.0),farads.y,shunts.y)
  let c=capacitor(vec3(2.0,0.0,0.0),farads.z,shunts.z)
  let ground=e.Bath{potential:reference,density:density}
  let s=if replace {
    bridge_from(a,b,c,ground,delta,amps,initial.x,initial.y,initial.z)
  } else {bridge(a,b,c,ground,delta,amps)}
  code=s.status
  error=s.residual
  if code==0{
    volts=vec3(s.left,s.middle,s.right)
    low=vec3(s.left_carry,s.middle_carry,s.right_carry)
    current=vec2(s.supply,s.out)
  }
}
