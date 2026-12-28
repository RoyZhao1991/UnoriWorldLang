// Electrically isolated capacitor, 60 Hz, no path to the environment.
use e from "std/circuit"
use geo from "std/spatial"
network discharge(a:e.Cell,room:e.Bath,dt:f32,j:f32){
  body a
  environment room
  advance dt
  retain a=2.0
  inject a=j
  solve a
}
input amps:f32=0.0
output code:i32=0
output x:f32=2.0
output tail:f32=0.0
output err:f32=0.0
on tick(dt){
  let a=e.Cell{box:geo.Box{lo:vec3(0.0),hi:vec3(1.0)},farads:1.0}
  let s=discharge(a,e.Bath{potential:0.0},dt,amps)
  code=s.status
  err=s.residual
  if code==0 {x=s.a;tail=s.a_carry}
}
