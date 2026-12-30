use g from "std/spatial"
use e from "std/circuit"
@equation fn bounded(d:f32,magnitude:f32)->f32{
  return magnitude*d/sqrt(d*d+1.0)
}
network arm(room:e.Bath,cell:e.Cell,n:f32,q:f32){
  environment room
  fixed start=0.0
  response bend(cell,start)=bounded(n)
  inject cell=q
  solve cell,bend
}
input drive:f32=1.0
input bound:f32=1.125
input offsetV:f32=0.0
output code:i32=0
output delta:f32=0.0
output residual:f32=0.0
on tick(_dt){
 let r=e.Bath{potential:offsetV}
 let c=e.Cell{box:g.Box{lo:vec3(0.0),hi:vec3(1.0)},farads:1.0}
 let solution=arm(r,c,bound,drive)
 code=solution.status
 delta=solution.cell
 residual=solution.residual
}
