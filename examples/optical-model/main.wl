program "一块玻璃里的光" {aspect:1.7777778}
const FRONT:f32=0.0
const BACK:f32=1.6
const SCREEN:f32=4.0
const RADIUS:f32=2.0
optics plate slab {
  front:FRONT, back:BACK, receiver:SCREEN
  ior:1.5, center:vec2(0.0), half:vec2(RADIUS)
}

state angle:f32=0.56
state moving:bool=false
output entry:vec2=vec2(0.0)
output exitPoint:vec2=vec2(0.0)
output power:f32=0.0
output status:i32=0
on key "Space" down {moving=!moving}
on key "ArrowLeft" down {angle-=0.08}
on key "ArrowRight" down {angle+=0.08}
on tick(dt){
  if moving {angle+=dt}
  let ray=vec3(0.74*sin(angle),0.0,1.0)
  let target=vec2(0.0)
  status=plate_status(target,ray)
  power=plate_transmission(target,ray)
  if status==0 {
    entry=plate_entry(target,ray)
    exitPoint=plate_exit(target,ray)
  } else {
    entry=vec2(0.0)
    exitPoint=vec2(0.0)
  }
}

on view(_a){
  let size=hud_size()
  let s=min(size.x/7.6,size.y/6.2)
  let origin=0.5*size-vec2(2.0*s,0.0)
  let ink=vec4(#B1CDD3,1.0)
  let beam=vec4(#FFCD78,1.0)
  let screen=origin+vec2(SCREEN*s,0.0)
  rect(vec2(0.0),size,vec4(#0C1D2B,1.0),0.0)
  rect(origin+vec2(FRONT,-RADIUS)*s,vec2(BACK-FRONT,2.0*RADIUS)*s,vec4(#194759,1.0),2.0)
  line(screen-vec2(0.0,s),screen+vec2(0.0,s),2.0,ink)
  if status==0 {
    let a=origin+vec2(FRONT,-entry.x)*s
    let b=origin+vec2(BACK,-exitPoint.x)*s
    line(a-(screen-b)*0.23,a,2.0,beam)
    line(a,b,2.0,beam)
    line(b,screen,2.0,beam)
    circle(a,4.0,beam)
    circle(b,4.0,beam)
    circle(screen,5.0,beam)
  } else {
    text(origin+vec2(0.0,2.35*s),15.0,beam,LEFT,"超出玻璃边界")
  }
  text(vec2(24.0,30.0),18.0,ink,LEFT,"平行玻璃板     /     双面透过率  {power:.4}")
  text(vec2(24.0,size.y-28.0),14.0,ink,LEFT,"左右键改变方向      空格自动扫动或暂停")
}
