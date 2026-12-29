// Five identical capacitors share a supply rail and a return. Translating
// the last two changes the contact graph but preserves the common mode.
use e from "std/circuit"
use geo from "std/spatial"
program "Rail" {tick_rate:60hz}
network bank(a:e.Cell,b:e.Cell,c:e.Cell,d:e.Cell,f:e.Cell,ground:e.Bath,v:f32){
  body a,b,c,d,f
  environment ground
  advance tick
  retain a=0.0,b=0.0,c=0.0,d=0.0,f=0.0
  fixed rail=v
  link feedA(rail,a)=0.5
  link feedB(rail,b)=0.5
  link feedC(rail,c)=0.5
  link feedD(rail,d)=0.5
  link feedF(rail,f)=0.5
  probe seam(c,d)
  solve a,b,c,d,f,seam
  publish contact=seam_info.area,current=seam
}
input churn:bool=false
input drive:f32=1.0
state signWord:f32=1.0
output status:i32=0
output contact:f32=0.0
output current:f32=0.0
output first:vec3=vec3(0.0)
output last:vec2=vec2(0.0)
fn cell(x:f32,z:f32)->e.Cell{
  let lo=vec3(x,0.0,z)
  return e.Cell{box:geo.Box{lo:lo,hi:lo+vec3(1.0)},farads:1.0,shunt:0.25}
}
on tick(dt){
  signWord= -signWord
  let z=if churn&&signWord<0.0 {1.0} else {0.0}
  let ground=e.Bath{potential:0.0,density:2.0}
  let s=bank(cell(0.0,0.0),cell(1.0,0.0),cell(2.0,0.0),cell(3.0,z),cell(4.0,z),ground,drive*signWord)
  status=s.status
  if status==0{
    first=vec3(s.a,s.b,s.c)
    last=vec2(s.d,s.f)
  }
}
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}
