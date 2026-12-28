// Four solids on a common plate. Distances are entered in units of 1/16 m.
use field from "std/thermal"
const UNIT:f32=0.0625

network packageHeat(die:field.Cell,plate:field.Cell,rail:field.Cell,cap:field.Cell,
                    room:field.Bath,mainWatts:f32,railWatts:f32){
  body die,plate,rail,cap
  environment room
  inject die=mainWatts
  inject rail=railWatts
  probe railCap(rail,cap)
  probe capDie(cap,die)
  probe capPlate(cap,plate)
  probe diePlate(die,plate)
  probe dieRail(die,rail)
  probe plateRail(plate,rail)
  probe dieRoom(die,room)
  probe plateRoom(plate,room)
  probe railRoom(rail,room)
  probe capRoom(cap,room)
  solve die,plate,rail,cap,railCap,capDie,capPlate,diePlate,dieRail,plateRail,dieRoom,plateRoom,railRoom,capRoom
}

input travel:vec3=vec3(0.0)
input extent:vec3=vec3(2.0)
input mainWatts:f32=12.0
input railWatts:f32=3.0
input capK:f32=2.0
input ambient:f32=20.0
input film:f32=8.0
input barrier:f32=0.00390625
output code:i32=0
output error:f32=0.0
output temps:vec4=vec4(0.0)
output mobile:vec3=vec3(0.0)
output staticFlux:vec3=vec3(0.0)
output toAir:vec4=vec4(0.0)
output patches:vec3=vec3(0.0)
output exposed:vec4=vec4(0.0)
output gains:vec3=vec3(0.0)
output kindY:i32=0
output lawY:i32=0
output lawAir:i32=0

on tick(t){
  let die=field.Cell{lo:UNIT*vec3(0.0,0.0,1.0),hi:UNIT*vec3(2.0,2.0,3.0),k:4.0}
  let plate=field.Cell{lo:vec3(0.0),hi:UNIT*vec3(4.0,4.0,1.0),k:8.0}
  let rail=field.Cell{lo:UNIT*vec3(2.0,0.0,1.0),hi:UNIT*vec3(4.0,4.0,5.0),k:1.5}
  let p=vec3(0.0,2.0,1.0)+travel
  let cap=field.Cell{lo:UNIT*p,hi:UNIT*(p+extent),k:capK}
  let room=field.Bath{temperature:ambient,film:film,contact:barrier}
  let r=packageHeat(die,plate,rail,cap,room,mainWatts,railWatts)
  code=r.status
  error=r.residual
  temps=vec4(r.die,r.plate,r.rail,r.cap)
  mobile=vec3(r.railCap,r.capDie,r.capPlate)
  staticFlux=vec3(r.diePlate,r.dieRail,r.plateRail)
  toAir=vec4(r.dieRoom,r.plateRoom,r.railRoom,r.capRoom)
  patches=vec3(r.railCap_info.area,r.capDie_info.area,r.capPlate_info.area)
  exposed=vec4(r.dieRoom_info.area,r.plateRoom_info.area,r.railRoom_info.area,r.capRoom_info.area)
  gains=vec3(r.railCap_info.gain,r.capDie_info.gain,r.capPlate_info.gain)
  kindY=r.capDie_info.kind
  lawY=r.capDie_info.law
  lawAir=r.capRoom_info.law
}
