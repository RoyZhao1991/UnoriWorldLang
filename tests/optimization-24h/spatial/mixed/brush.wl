use g from "std/spatial"
use e from "std/circuit"
use r from "std/rules"

@equation fn bead(d:f32,k:f32,c:f32)->f32{return d*(k+c*d*d)}
network junction(ground:e.Bath,left:e.Cell,right:e.Cell,high:f32,load:f32,
                 k:f32,c:f32,custom:r.Choice,author:r.Choice){
  environment ground
  fixed terminal=high
  response feed(left,terminal)=bead(k,c)
  inject left=load
  rule (left,right)=custom
  override (right,left)=author
  probe seam(left,right)
  probe back(ground,right)
  solve left,right,feed,seam,back
}

input gap:f32=0.0
input slide:f32=0.0
input groundV:f32=0.0
input highV:f32=1.0
input leftShunt:f32=0.25
input rightShunt:f32=1.0
input leakage:f32=0.0
input density:f32=2.0
input linear:f32=1.0
input cubic:f32=0.5
input injected:f32=0.0
input customMode:i32=0
input customValue:f32=0.0
input authorMode:i32=0
input authorValue:f32=0.0
output code:i32=0
output residual:f32=0.0
output volts:vec2=vec2(0.0)
output flows:vec3=vec3(0.0)
output area:f32=0.0
output bare:f32=0.0
output gain:f32=0.0
output automatic:f32=0.0
output normal:i32=0
output origin:i32=0
on tick(_dt){
 let room=e.Bath{potential:groundV,density:density,leakage:leakage}
 let a=e.Cell{box:g.Box{lo:vec3(0.0),hi:vec3(1.0)},farads:1.0,shunt:leftShunt}
 let v=vec3(1.0+gap,slide,0.0)
 let b=e.Cell{box:g.Box{lo:v,hi:v+vec3(1.0)},farads:1.0,shunt:rightShunt}
 let q=junction(room,a,b,highV,injected,linear,cubic,
                r.Choice{mode:customMode,value:customValue},r.Choice{mode:authorMode,value:authorValue})
 code=q.status
 residual=q.residual
 volts=vec2(q.left,q.right)
 flows=vec3(q.feed,q.seam,q.back)
 area=q.seam_info.area
 bare=q.back_info.area
 gain=q.seam_info.gain
 automatic=q.seam_info.automatic
 normal=q.seam_info.normal
 origin=q.seam_info.source
}
