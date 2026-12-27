// A hollow solid with an enclosed cavity and a disconnected island.
use f from "std/form"
use stock from "std/stock"
const N:i32=65536
mesh Shell {
  f.box(vec3(0.0),vec3(1.0),NO_ROTATION)
  f.box(vec3(0.0),vec3(0.5),NO_ROTATION)
  f.box(vec3(2.5,0.0,0.0),vec3(0.5),NO_ROTATION)
}
const skin:[vec4;N]=sample_mesh(Shell,"surface")
const solid:[vec4;N]=sample_mesh(Shell,"volume")
state invalid:i32=0
state island:i32=0
state outer:i32=0
fn extent(q:vec3)->f32{return max(abs(q.x),max(abs(q.y),abs(q.z)))}
on start{
  for i in 0..N{
    let q=solid[i].xyz
    if q.x>=2.0{
      island+=1
      if extent(q-vec3(2.5,0.0,0.0))>0.5{invalid+=1}
    }else{
      let r=extent(q)
      if r<0.5 || r>1.0{invalid+=1}
    }
    let b=skin[i].xyz
    if extent(b)==1.0{outer+=1}
    else if extent(b)!=0.5 && extent(b-vec3(2.5,0.0,0.0))!=0.5{invalid+=1}
  }
}
on view(_a){
  camera{eye:vec3(1.1,1.2,6.0),look:vec3(1.0,0.0,0.0)}
  // CPU preview of a strided subset. The validation above visits every point.
  for k in 0..512{
    draw stock.Block with stock.Lamp at transform(skin[k*128].xyz,NO_ROTATION,vec3(0.013)) tint vec4(0.2,0.7,0.95,1.0)
    draw stock.Block with stock.Lamp at transform(solid[k*128].xyz,NO_ROTATION,vec3(0.017)) tint vec4(1.0,0.45,0.1,1.0)
  }
}
