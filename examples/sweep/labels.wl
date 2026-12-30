use geo from "std/spatial"
use sweep from "std/sweep"

program "交叉标注  ·  时序避让" {tick_rate:60hz}

// The text cards share one depth layer. Their explicit card rectangles
// and their complete horizontal travel are independent of font metrics.
input offset:f32=0.0
input reroute:bool=true
output status:i32=0
output conflict:bool=false
output entry:vec2=vec2(0.0)
output departure:vec2=vec2(0.0)
output lift:f32=0.0
state phase=0.0
state frozen=false
const width:f32=144.0
const height:f32=52.0
const span:f32=640.0
fn card(x:f32,y:f32)->geo.Box{
  return geo.Box{lo:vec3(x,y,0.0),hi:vec3(x+width,y+height,1.0)}
}
fn seek(p:vec2){phase=saturate((1.0+p.x)*0.5);frozen=true}
on pointer down(p,_b){seek(p)}
on pointer move(p,_delta){if frozen{seek(p)}}
on pointer up(_p,_b){frozen=false}
on tick(dt){
  if !frozen{phase=fract(phase+dt*0.2)}
  let d=vec3(span,0.0,0.0)
  let r=sweep.boxes(card(0.0,0.0),d,card(span,offset),-d)
  status=r.status
  conflict=status==sweep.OK&&r.hit
  entry=r.enter
  departure=r.leave
  lift=0.0
  if status!=sweep.OK{phase=0.0}
  else if conflict&&reroute{
    let up=smoothstep(entry.x-0.15,entry.x,phase)
    let down=smoothstep(departure.y,departure.y+0.15,phase)
    lift=(down-up)*(height+20.0+max(offset,0.0))
  }
}
on view(_alpha){
  let size=hud_size()
  let center=size*0.5
  let s=min(1.0,size.x/900.0)
  let a=center+vec2((phase-0.5)*span,0.0)*s
  let b=center+vec2((0.5-phase)*span,offset+lift)*s
  let extent=vec2(width,height)*s
  let ink=vec4(0.045,0.075,0.12,1.0)
  rect(vec2(0.0),size,ink)
  text(center+vec2(0.0,-185.0),24.0,vec4(1.0),CENTER,"交叉标注    /    拖动查看路径")
  line(a,b,1.0,vec4(0.35,0.4,0.49,1.0))
  rect(a-extent*0.5,extent,vec4(0.42,0.91,0.83,1.0),9.0*s)
  rect(b-extent*0.5,extent,vec4(1.0,0.74,0.33,1.0),9.0*s)
  text(a,19.0*s,ink,CENTER,"到达量")
  text(b,19.0*s,ink,CENTER,"发出量")
  if conflict{text(center+vec2(0.0,148.0),18.0,vec4(1.0),CENTER,"同轨时的相交区间  {entry.x:.3} 至 {departure.y:.3}")}
  if status!=sweep.OK{text(center+vec2(0.0,148.0),18.0,vec4(1.0),CENTER,"无法判定，已暂停  ·  状态 {status}")}
}
