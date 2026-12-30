use field from "std/thermal"
use choose from "std/rules"

fn valid(k:f32,c:f32)->bool{return k>0.0&&c>=0.0}
@potential @parameters(valid)
fn transfer(d:f32,k:f32,c:f32)->f32{return 0.5*k*d*d+0.25*c*d*d*d*d}

network sink(air:field.Bath,fin:field.Cell,plate:field.Cell,base:field.Cell,
             h:f32,p:f32,k:f32,c:f32,policy:choose.Choice){
  environment air
  fixed reservoir=h
  potential boundary(plate,reservoir)=transfer(k,c)
  inject plate=p
  override (plate,fin)=policy
  probe contact(plate,fin)
  probe side(plate,air)
  solve plate,base,fin,boundary,contact,side
}

input gap:f32=0.0
input slide:f32=0.0
input conductivity:f32=2.0
input film:f32=0.5
input joint:f32=0.125
input blocked:bool=false
input target:f32=1.0
input power:f32=0.25
input linear:f32=0.5
input cubic:f32=0.25
output code:i32=0
output residual:f32=0.0
output heat:vec3=vec3(0.0)
output flows:vec3=vec3(0.0)
output bare:f32=0.0
output gain:f32=0.0
output area:f32=0.0
output automatic:f32=0.0
on tick(_dt){
 let env=field.Bath{temperature:0.0,film:film,contact:joint}
 let x=field.Cell{lo:vec3(-1.0,0.0,0.0),hi:vec3(0.0,1.0,1.0),k:1.0}
 let y=field.Cell{lo:vec3(0.0),hi:vec3(1.0),k:2.0}
 let pos=vec3(1.0+gap,slide,0.0)
 let z=field.Cell{lo:pos,hi:pos+vec3(1.0),k:conductivity}
 let policy=if blocked{choose.disable()}else{choose.inherit()}
 let result=sink(env,z,y,x,target,power,linear,cubic,policy)
 code=result.status
 residual=result.residual
 heat=vec3(result.base,result.plate,result.fin)
 flows=vec3(result.boundary,result.contact,result.side)
 bare=result.side_info.area
 area=result.contact_info.area
 automatic=result.contact_info.automatic
 gain=result.contact_info.gain
}
