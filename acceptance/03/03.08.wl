// A cancelled request still occupies its reservation. A late completion
// cannot turn the old ticket into a live resource after ownership changes.
use s from "std/streaming" with {TILES:2,LEVELS:1}
use p from "std/planet"
const cap:s.Cost=s.Cost{cpu:4096,gpu:8192,particles:32,lights:2}
const plan:s.Settings=s.Settings{limit:cap,parallel:1}
state elapsed:i32=0
state first:i32=0
state held:bool=false
state rejected:bool=false
state recycled:bool=false
state resident:i32= -1
state failures:i32=0
state charge:i32=0
fn facing(i:i32)->s.View{
  return s.View{eye:p.Address{x:1200000+i},far:60.0}
}
on start{
  for i in 0..2{
    s.bounds(i,p.Address{x:1200000+i,local:vec3(0.0,0.0,-10.0)},1.0)
    s.level(i,0.0,cap)
  }
  let v=facing(0)
  s.update(v,v,plan,0.0)
  first=s.page(0,0).ticket
}
on tick(dt){
  elapsed+=1
  let ix=if elapsed<6 {1} else {0}
  let v=facing(ix)
  s.update(v,v,plan,dt)
  if elapsed==1{
    held=s.page(0,0).phase==s.CANCEL && s.page(1,0).phase==s.EMPTY && s.pending()==1 && s.usage().gpu==8192
    rejected= !s.complete(0,0,first)
  }
  if elapsed>=3{
    for i in 0..2{
      let a=s.page(i,0)
      if a.phase==s.CANCEL || a.phase==s.DROP {s.release(i,0,a.ticket)}
      if a.phase==s.REQUEST{
        if i==0{recycled=a.ticket!=first && !s.release(0,0,first)}
        s.complete(i,0,a.ticket)
      }
    }
    s.update(v,v,plan,0.0)
  }
  let cost=s.usage()
  if cost.cpu>cap.cpu || cost.gpu>cap.gpu || cost.particles>cap.particles || cost.lights>cap.lights{failures+=1}
  resident=if s.page(ix,0).weight>0.0 {ix} else { -1}
  charge=cost.cpu
}
on view(_a){
  let ink=if resident<0 {#ffa740} else {#29bfc3}
  rect(vec2(68.0,300.0),vec2(f32(charge)*0.25,24.0),vec4(ink,1.0),0.0)
  text(vec2(68.0,270.0),28.0,vec4(1.0),LEFT,"CPU {charge} / 4096     tile {resident}")
}
