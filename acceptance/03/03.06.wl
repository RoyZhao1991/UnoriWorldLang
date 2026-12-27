// Delay the incoming detail by three ticks while keeping the current page.
use s from "std/streaming" with {TILES:2,LEVELS:2}
use p from "std/planet"
use stock from "std/stock"
program "Predictive detail" {tick_rate:10hz}
const policy:s.Settings=s.Settings{limit:s.Cost{gpu:20},fade:0.4}
state t:i32=0
state before:f32=0.0
state after:f32=0.0
state prefetched:bool=false
state z:f32=0.0
state x:f32=0.0
state misses:i32=0
fn drive(dt:f32){
  let local=t%30
  x=if local>=18 {120.0} else {0.0}
  z=if local>0 && local<6 { -10.0} else {0.0}
  let v=s.View{eye:p.Address{local:vec3(x,0.0,z)},height:540.0}
  let aim=s.predict(v,vec3(300.0,0.0,-z/0.4),0.4)
  let upcoming=if local>=18 {s.predict(v,vec3(-300.0,0.0,0.0),0.4)} else {aim}
  for i in 0..2{
    for l in 0..2{
      let a=s.page(i,l)
      if a.phase==s.CANCEL || a.phase==s.DROP{s.release(i,l,a.ticket)}
      if a.phase==s.REQUEST && (l==0 || local>=4){s.complete(i,l,a.ticket)}
    }
  }
  s.update(v,upcoming,policy,dt)
  let tile=if local>=18 {1} else {0}
  before=s.page(tile,0).weight
  after=s.page(tile,1).weight
  if local==1{prefetched= !s.visible(1) && s.page(1,0).phase==s.READY}
  if t>0 && before+after<0.9999{misses+=1}
}
on start{
  for i in 0..2{
    s.bounds(i,p.Address{local:vec3(120.0*f32(i),0.0,-15.0)},1.0)
    s.level(i,0.0,s.Cost{gpu:2})
    s.level(i,100.0,s.Cost{gpu:8})
  }
  drive(0.0)
  drive(0.0)
}
on tick(dt){t+=1;drive(dt)}
on view(_a){
  camera{eye:vec3(x,0.0,z),look:vec3(x,0.0,-15.0),fov:60deg}
  if before+after>0.0{
    let shade=before*vec3(0.28,0.8,0.9)+after*vec3(0.95,0.52,0.12)
    draw stock.Block with stock.Lamp at transform(vec3(x,0.0,-15.0),yaw(after*0.55),vec3(0.52)) tint vec4(shade,1.0)
    for j in 0..8{
      if after>0.0{
        let a=f32(j)*PI/4.0
        draw stock.Block with stock.Lamp at transform(vec3(x+cos(a)*0.8,sin(a)*0.8,-15.0),NO_ROTATION,vec3(after*0.06)) tint vec4(shade,1.0)
      }
    }
  }
}
