// Spur gear profile with a 20 degree pressure angle. The tooth outline is
// shared between the indexed mesh and its analytic ray query. +Z is the axis.
use form from "std/form"
use mech from "std/mechanics"
pub fn pitch(teeth:i32,module_:f32)->f32 {return 0.5*module_*f32(teeth)}
pub fn driven(angle:f32,teeth:i32,mate:i32)->f32 {
  return PI/f32(mate)-angle*f32(teeth)/f32(mate)
}
fn sample(i:i32,teeth:i32,module_:f32)->vec2 {
  let pitchR=pitch(teeth,module_)
  let base=pitchR*cos(20deg)
  let low=pitchR-1.25*module_
  let high=pitchR+module_
  let j=i%11
  let divided=if j>5 {10-j} else {j-1}
  let u=f32(clamp(divided-1,0,3))/3.0
  let r=mix(max(base,low+0.01*module_),high,u)
  let phi=acos(clamp(base/r,0.0,1.0))
  let flank=(PI*0.5-0.038)/f32(teeth)+tan(20deg)-20deg-(tan(phi)-phi)
  let a=f32(i/11)*TAU/f32(teeth)+(if j==0 {-PI/f32(teeth)} else {if j>5 {flank} else {-flank}})
  let radius=if j<=1 || j==10 {low} else {r}
  return radius*vec2(cos(a),sin(a))
}
fn rim(z:f32,teeth:i32,module_:f32)->i32 {
  var start=0
  for i in 0..teeth*11 {
    let k=vert(vec3(sample(i,teeth,module_),z))
    if i==0 {start=k}
  }
  return start
}
pub fn gear(teeth:i32,module_:f32,bore:f32,h:f32) {
  require(teeth>=18 && teeth<=180 && module_>0.0,"expected 18..180 teeth with a positive module")
  require(h>0.0 && bore>0.0 && bore<pitch(teeth,module_)-1.25*module_,"bore intersects gear root or empty face")
  let n=teeth*11
  let a=rim(-h,teeth,module_)
  let b=rim(h,teeth,module_)
  let spin=axis_angle(vec3(0.0,0.0,1.0),-PI/f32(teeth))
  let c=form.ellipse(Transform{pos:vec3(0.0,0.0,h),rot:spin},vec2(bore),n)
  let d=form.ellipse(Transform{pos:vec3(0.0,0.0,-h),rot:spin},vec2(bore),n)
  form.bridge(a,b,n,true,false)
  form.bridge(b,c,n,true,false)
  form.bridge(c,d,n,true,false)
  form.bridge(d,a,n,true,false)
}
fn side(o:vec3,d:vec3,a:vec3,b:vec3,c:vec3,e:vec3)->f32 {
  return min(mech.triangle(o,d,a,b,c),mech.triangle(o,d,a,c,e))
}
// Narrow phase is evaluated on input only. The cylindrical bound rejects
// rays outside the rim. The inner bore is open, not a selectable face.
pub fn hit(o:vec3,d:vec3,teeth:i32,module_:f32,bore:f32,h:f32)->f32 {
  let high=pitch(teeth,module_)+module_
  if mech.sleeve(o,d,0.0,high+0.001,h)==mech.MISS {return mech.MISS}
  let n=teeth*11
  var result=mech.MISS
  var u=sample(0,teeth,module_)
  let phase=PI/f32(teeth)
  var v=bore*vec2(cos(phase),-sin(phase))
  for i in 1..n+1 {
    let x=sample(i%n,teeth,module_)
    let a=f32(i%n)*TAU/f32(n)-phase
    let y=bore*vec2(cos(a),sin(a))
    result=min(result,side(o,d,vec3(u,h),vec3(x,h),vec3(y,h),vec3(v,h)))
    result=min(result,side(o,d,vec3(u,-h),vec3(x,-h),vec3(y,-h),vec3(v,-h)))
    result=min(result,side(o,d,vec3(u,-h),vec3(x,-h),vec3(x,h),vec3(u,h)))
    result=min(result,side(o,d,vec3(v,-h),vec3(y,-h),vec3(y,h),vec3(v,h)))
    u=x
    v=y
  }
  return result
}
