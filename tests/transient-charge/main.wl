use rc from "rc.wl"

network bridge(left:rc.Site,middle:rc.Site,right:rc.Site,ground:rc.Return,delta:f32,amps:f32){
  body middle,right,left
  environment ground
  advance delta
  inject left=amps
  probe supply(left,middle)
  probe out(middle,right)
  solve left,middle,right,supply,out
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
on tick(dt){
  let v=if replace{initial}else{volts}
  let w=if replace{vec3(0.0)}else{low}
  let a=rc.capacitor(vec3(0.0),farads.x,shunts.x,v.x,w.x)
  let b=rc.capacitor(vec3(1.0,gap,0.0),farads.y,shunts.y,v.y,w.y)
  let c=rc.capacitor(vec3(2.0,0.0,0.0),farads.z,shunts.z,v.z,w.z)
  let r=bridge(a,b,c,rc.Return{potential:reference,density:density},delta,amps)
  code=r.status
  error=r.residual
  if code==0{
    volts=vec3(r.left,r.middle,r.right)
    low=vec3(r.left_carry,r.middle_carry,r.right_carry)
    current=vec2(r.supply,r.out)
    normal=r.supply_info.normal
    area=r.supply_info.area
  }
}
