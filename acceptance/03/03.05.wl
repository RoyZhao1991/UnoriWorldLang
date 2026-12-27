// A single tier selects geometry, finish, particle count and lights together.
use s from "std/streaming" with {TILES:1,LEVELS:2}
use p from "std/planet"
use stock from "std/stock"
const budget:s.Settings=s.Settings{limit:s.Cost{cpu:256,gpu:2048,particles:17,lights:3},fade:0.0}
state nearView:bool=false
state tier:i32=0
state samples:i32=0
state lamps:i32=0
state stepNo:i32=0
state z:f32=18.0
state spent:s.Cost=s.Cost{}
fn prepare(){
  z=if nearView {5.0} else {18.0}
  let cam=s.View{eye:p.Address{local:vec3(0.0,0.0,z)},height:540.0}
  s.update(cam,cam,budget,0.0)
  for l in 0..2{
    let a=s.page(0,l)
    if a.phase==s.REQUEST{s.complete(0,l,a.ticket)}
  }
  s.update(cam,cam,budget,0.0)
  for l in 0..2{
    let a=s.page(0,l)
    if a.phase==s.DROP || a.phase==s.CANCEL{s.release(0,l,a.ticket)}
    if a.weight>0.0{tier=l}
  }
  spent=s.usage()
  lamps=spent.lights
  samples=spent.particles
}
on start{
  s.bounds(0,p.Address{},1.25)
  s.level(0,0.0,s.Cost{cpu:16,gpu:160,particles:1,lights:1})
  s.level(0,150.0,s.Cost{cpu:240,gpu:1888,particles:16,lights:2})
  prepare()
}
on tick(_dt){
  stepNo+=1
  nearView=(stepNo/60)%2==1
  prepare()
}
on view(_a){
  camera{eye:vec3(0.0,0.0,z),look:vec3(0.0),fov:60deg}
  let x=transform(vec3(0.0),NO_ROTATION,vec3(0.46,0.56,0.46))
  if tier==0 {draw stock.Block with stock.Lamp at x tint vec4(0.42,0.51,0.9,1.0)}
  else {draw stock.Pipe with stock.Brushed at x tint vec4(0.12,0.44,0.9,1.0)}
  for i in 0..lamps{
    light{at:vec3(f32(i)*2.0-1.0,1.0,1.0),color:vec3(2.0,1.6,2.8)}
  }
  for i in 0..samples{
    let a=TAU*f32(i)/f32(samples)+now()
    let q=vec3(0.92*cos(a),0.92*sin(a),0.0)
    draw stock.Block with stock.Lamp at transform(q,NO_ROTATION,vec3(0.036)) tint vec4(0.8,0.35,0.1,1.0)
  }
}
