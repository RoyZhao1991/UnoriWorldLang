// Two rigid links. The unknown is the elbow in metres, with the base
// at the origin. Both constraints and both seeds use the same coordinates.
program "两连杆机械臂" {aspect:1.7777778}
const UPPER:f32=1.25
const LOWER:f32=0.75
const NEAR:f32=UPPER-LOWER
const FAR:f32=UPPER+LOWER
const HOME:vec2=vec2(1.125,0.75)
const BASE:vec2=vec2(384.0,360.0)
const SCALE:f32=144.0

// Measure q from the fully extended upper arm, in the frame pointing
// toward the target. Factor differences of squares before evaluating
// them so the residual retains small displacements near full extension.
@equation fn reach(q:vec2,r:f32)->vec2{
  let h=q.y*q.y
  let arm=q.x*(q.x+2.0*UPPER)
  let wrist=(q.x+(NEAR-r))*(q.x+(FAR-r))
  return vec2(arm+h,wrist+h)
}

output goal:vec2=HOME
output elbowA:vec2=vec2(0.0)
output elbowB:vec2=vec2(0.0)
output poses:i32=0
state held:bool=false
fn aim(t:vec2){
  goal=t
  elbowA=vec2(0.0)
  elbowB=vec2(0.0)
  let r=length(t)
  if r<NEAR || r>FAR{poses=0;return}
  let axis=t/r
  // At full extension or full fold the two circles are tangent.
  if r==NEAR || r==FAR{
    elbowA=axis*UPPER
    elbowB=elbowA
    poses=1
    return
  }
  // Start on opposite sides of the line between the base and the goal.
  let normal=vec2(-axis.y,axis.x)
  let a=reach_solve(vec2(0.0,0.25),0.000001,r)
  let b=reach_solve(vec2(0.0,-0.25),0.000001,r)
  if a.status!=0 || b.status!=0 || a.point.y<=b.point.y{
    poses= -1
    return
  }
  elbowA=axis*(UPPER+a.point.x)+normal*a.point.y
  elbowB=axis*(UPPER+b.point.x)+normal*b.point.y
  poses=2
}
fn reset(){held=false;aim(HOME)}
fn logical(p:vec2)->vec2{return vec2(640.0,360.0)+p*vec2(360.0,-360.0)}
fn drag(p:vec2){
  let x=clamp(p.x,20.0,748.0)
  let y=clamp(p.y,20.0,700.0)
  aim((vec2(x,y)-BASE)/vec2(SCALE,-SCALE))
}
on start{reset()}
on pointer down(p,b){
  if b!=0{return}
  let h=logical(p)
  if h.x<768.0{held=true;drag(h)}
  if h.x>1100.0 && h.x<1232.0 && h.y>617.0 && h.y<673.0{reset()}
}
on pointer move(p,_d){if held{drag(logical(p))}}
on pointer up(_p,_b){held=false}
on key "KeyR" down{reset()}

const PAPER:vec4=vec4(0.953,0.962,0.949,1.0)
const INK:vec4=vec4(0.059,0.133,0.17,1.0)
const WHITE:vec4=vec4(0.97,0.985,0.98,1.0)
const SOFT:vec4=vec4(0.64,0.73,0.75,1.0)
const GRID:vec4=vec4(0.15,0.32,0.34,0.1)
const GUIDE:vec4=vec4(0.30,0.45,0.46,0.62)
const TEAL:vec4=vec4(0.0,0.52,0.48,1.0)
const ORANGE:vec4=vec4(0.91,0.35,0.14,1.0)
const MINT:vec4=vec4(0.34,0.90,0.77,1.0)
const GOLD:vec4=vec4(1.0,0.75,0.16,1.0)
const PEACH:vec4=vec4(1.0,0.62,0.37,1.0)

fn screen(q:vec2)->vec2{return BASE+vec2(SCALE,-SCALE)*q}
fn grid(){
  rect(vec2(0.0),vec2(768.0,720.0),PAPER,0.0)
  circle(BASE,FAR*SCALE+1.5,GUIDE)
  circle(BASE,FAR*SCALE,vec4(0.884,0.925,0.91,1.0))
  circle(BASE,NEAR*SCALE+1.5,GUIDE)
  circle(BASE,NEAR*SCALE,PAPER)
  for i in 0..19{
    let t=36.0*(f32(i)-9.0)
    line(vec2(42.0,BASE.y+t),vec2(726.0,BASE.y+t),1.0,GRID)
    line(vec2(BASE.x+t,36.0),vec2(BASE.x+t,684.0),1.0,GRID)
  }
  line(vec2(42.0,360.0),vec2(726.0,360.0),1.0,GUIDE)
  line(vec2(384.0,36.0),vec2(384.0,684.0),1.0,GUIDE)
  let handle=screen(goal)
  if length(handle-vec2(708.0,375.0))>40.0{
    text(vec2(718.0,367.0),14.0,INK,RIGHT,"+X")
  }
  if length(handle-vec2(407.0,38.0))>40.0{
    text(vec2(397.0,30.0),14.0,INK,LEFT,"+Y")
  }
  for i in 0..72{
    let a=f32(i)*TAU/72.0
    let v=vec2(cos(a),sin(a))
    let h=if i%6==0 {10.0} else {4.0}
    line(BASE+v*290.0,BASE+v*(290.0+h),1.3,GUIDE)
  }
  if handle.x<150.0 && handle.y>600.0{return}
  line(vec2(46.0,663.0),vec2(118.0,663.0),2.0,INK)
  for i in 0..2{
    let x=46.0+f32(i)*72.0
    line(vec2(x,658.0),vec2(x,668.0),2.0,INK)
  }
  text(vec2(82.0,633.0),15.0,INK,CENTER,"0.5 m")
}
fn pin(p:vec2,r:f32,c:vec4){
  circle(p,r+2.0,INK)
  circle(p,r,c)
  circle(p,r*0.62,INK)
  circle(p,r*0.36,WHITE)
}
fn bar(a:vec2,b:vec2,c:vec4){
  line(a,b,23.0,INK)
  line(a,b,19.0,c)
  line(mix(a,b,0.21),mix(a,b,0.79),4.0,vec4(0.0,0.0,0.0,0.23))
}
fn pose(q:vec2,c:vec4){
  let h=screen(q)
  bar(BASE,h,c)
  bar(h,screen(goal),c)
  pin(h,16.0,c)
}
fn angles(q:vec2,y:f32,c:vec4){
  let u=goal-q
  let shoulder=atan2(q.y,q.x)*360.0/TAU
  let elbow=atan2(q.x*u.y-q.y*u.x,dot(q,u))*360.0/TAU
  text(vec2(1080.0,y),23.0,c,RIGHT,"{shoulder:.1}°")
  text(vec2(1222.0,y),23.0,c,RIGHT,"{elbow:.1}°")
}
fn panel(){
  rect(vec2(768.0,0.0),vec2(512.0,720.0),INK,0.0)
  text(vec2(826.0,55.0),14.0,MINT,LEFT,"W O R L D L A N G     /     逆运动学")
  text(vec2(824.0,98.0),39.0,WHITE,LEFT,"两连杆机械臂")
  text(vec2(826.0,166.0),17.0,SOFT,LEFT,"上臂   {UPPER:.2} m       前臂   {LOWER:.2} m")
  for i in 0..2{
    let y=223.0+f32(i)*352.0
    line(vec2(826.0,y),vec2(1222.0,y),1.0,vec4(0.7,0.8,0.8,0.28))
  }
  text(vec2(826.0,254.0),16.0,SOFT,LEFT,"目标坐标   /   m")
  text(vec2(826.0,288.0),28.0,WHITE,LEFT,"X   {goal.x:.3}")
  text(vec2(1044.0,288.0),28.0,WHITE,LEFT,"Y   {goal.y:.3}")
  if poses>0{
    text(vec2(826.0,374.0),16.0,SOFT,LEFT,"可行姿态")
    text(vec2(1080.0,374.0),16.0,SOFT,RIGHT,"肩角")
    text(vec2(1222.0,374.0),16.0,SOFT,RIGHT,"肘角")
    circle(vec2(834.0,438.0),7.0,MINT)
    text(vec2(858.0,424.0),20.0,WHITE,LEFT,"姿态 A")
    angles(elbowA,422.0,MINT)
    if poses==2{
      circle(vec2(834.0,504.0),7.0,PEACH)
      text(vec2(858.0,490.0),20.0,WHITE,LEFT,"姿态 B")
      angles(elbowB,488.0,PEACH)
    }else{
      text(vec2(826.0,490.0),19.0,SOFT,LEFT,"到达边界，两种姿态重合")
    }
  }else{
    if poses==0{
      text(vec2(826.0,394.0),25.0,PEACH,LEFT,"目标不可达")
      if length(goal)<NEAR{
        text(vec2(826.0,446.0),18.0,WHITE,LEFT,"离基座过近，请向外拖动。")
      }else{
        text(vec2(826.0,446.0),18.0,WHITE,LEFT,"超出臂展，请向内拖动。")
      }
    }else{
      text(vec2(826.0,394.0),25.0,PEACH,LEFT,"无法确认两种姿态")
      text(vec2(826.0,446.0),18.0,WHITE,LEFT,"请微调目标，避开临界位置。")
    }
    text(vec2(826.0,494.0),17.0,SOFT,LEFT,"可达半径   {NEAR:.2} – {FAR:.2} m")
  }
  circle(vec2(835.0,646.0),9.0,WHITE)
  circle(vec2(835.0,646.0),5.0,INK)
  circle(vec2(835.0,646.0),3.0,GOLD)
  text(vec2(858.0,633.0),18.0,WHITE,LEFT,"拖动左图中的目标点")
  rect(vec2(1100.0,617.0),vec2(132.0,56.0),vec4(0.13,0.23,0.27,1.0),9.0)
  text(vec2(1166.0,633.0),17.0,MINT,CENTER,"R    复位")
}
on view(_a){
  grid()
  if poses==2{pose(elbowB,ORANGE)}
  if poses>0{pose(elbowA,TEAL)}
  pin(BASE,21.0,WHITE)
  let target=screen(goal)
  let marker=if poses>0 {INK} else {ORANGE}
  circle(target,17.0,marker)
  circle(target,13.0,WHITE)
  circle(target,9.0,INK)
  circle(target,6.0,GOLD)
  panel()
}
