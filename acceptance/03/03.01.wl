// The camera crosses all three signed cell boundaries and retraces its path.
use p from "std/planet" with {BLOCK:1.0}
use s from "std/stock"
program "Floating eye" {tick_rate:120hz}
const startPoint:p.Address=p.Address{x:1500000000,y:-1250000000,z:601000000,
  local:vec3(0.4998779296875,-0.4998779296875,0.4998779296875)}
const stepSize:vec3=vec3(0.0009765625,-0.00048828125,0.001953125)
const probe:vec3=vec3(0.000001,-0.000002,0.000003)
state eye:p.Address=startPoint
state beacon:p.Address=p.Address{}
state frameNumber:i32=0
output displacement:vec3=vec3(0.0)
output apparent:vec3=vec3(0.0)
output micro:vec3=vec3(0.0)
output naive:f32=0.0
output distant:vec3=vec3(0.0)
output ok:bool=false
fn measure(){
  displacement=p.offset(eye,startPoint)
  apparent=p.offset(beacon,eye)
  micro=p.offset(p.move(eye,probe),eye)
  let flat=f32(eye.x)+eye.local.x
  naive=flat-(f32(startPoint.x)+startPoint.local.x)
  let amount=f32(min(frameNumber,8192-frameNumber))
  ok=distance(displacement,stepSize*amount)==0.0 &&
     distance(apparent+displacement,vec3(2.0,-1.0,-7.0))==0.0 &&
     distance(micro,probe)<0.00000008
}
on start{
  beacon=p.move(startPoint,vec3(2.0,-1.0,-7.0))
  distant=p.offset(p.Address{x:-1500000000,y:1250000000,z:-601000000},eye)
  measure()
}
on tick(_dt){
  eye=p.move(eye,if frameNumber<4096 {stepSize} else {-stepSize})
  frameNumber=(frameNumber+1)%8192
  measure()
}
material Ink display {surface(f){return Surface{albedo:#55d1d2,normal:f.normal}}}
on view(_a){
  camera{eye:vec3(0.0),look:vec3(0.0,0.0,-1.0),fov:60deg,near:0.01,range:100.0}
  draw s.Panel with Ink at Transform{pos:apparent,scale:vec3(0.75)}
  text(vec2(48.0,55.0),24.0,vec4(1.0),LEFT,"Cell {eye.x}     X travel {displacement.x:.5} m     single float {naive:.1} m")
}
