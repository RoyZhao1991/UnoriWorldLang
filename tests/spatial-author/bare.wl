use field from "std/thermal"

network packageHeat(room:field.Bath,rail:field.Cell,plate:field.Cell,die:field.Cell,cap:field.Cell,p:f32,q:f32){
  body rail,die,cap,plate
  environment room
  inject rail=q
  inject die=p
  solve cap,die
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
output temps:vec2=vec2(0.0)

on tick(t){
  let room=field.Bath{temperature:ambient,film:film,contact:barrier}
  let rail=field.Cell{lo:vec3(0.125,0.0,0.0625),hi:vec3(0.25,0.25,0.3125),k:1.5}
  let plate=field.Cell{lo:vec3(0.0),hi:vec3(0.25,0.25,0.0625),k:8.0}
  let die=field.Cell{lo:vec3(0.0,0.0,0.0625),hi:vec3(0.125,0.125,0.1875),k:4.0}
  let low=(vec3(0.0,2.0,1.0)+travel)/16.0
  let cap=field.Cell{lo:low,hi:low+extent/16.0,k:capK}
  let r=packageHeat(room,rail,plate,die,cap,mainWatts,railWatts)
  code=r.status
  temps=vec2(r.cap,r.die)
}
