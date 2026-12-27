// Model units for distances. Cubic Bézier position and derivative are also
// pure functions usable by a patch, a camera or the fixed-step simulation.
use form from "std/form"
pub fn cubic(a:vec3,b:vec3,c:vec3,d:vec3,t:f32)->vec3 {
  let left=mix(a,b,t)
  let mid=mix(b,c,t)
  let right=mix(c,d,t)
  return mix(mix(left,mid,t),mix(mid,right,t),t)
}
pub fn derivative(a:vec3,b:vec3,c:vec3,d:vec3,t:f32)->vec3 {
  return mix(mix(b-a,c-b,t),mix(c-b,d-c,t),t)*3.0
}
// Sweep a varying circular cross section along the cubic. The caller's
// guide fixes roll. A tangent parallel to it is diagnosed by loopAt.
pub fn pipe(a:vec3,b:vec3,c:vec3,d:vec3,guide:vec3,ra:f32,rb:f32,steps:i32,sides:i32) {
  require(steps>=1 && sides>=3 && min(ra,rb)>0.0,"pipe requires a positive radius, at least 1 span and 3 sides")
  var prev=0
  for i in 0..steps+1 {
    let t=f32(i)/f32(steps)
    let row=form.loopAt(cubic(a,b,c,d,t),derivative(a,b,c,d,t),guide,mix(ra,rb,t),sides)
    if i==0 {form.cap(row,sides,true)} else {form.bridge(prev,row,sides,true,false)}
    prev=row
  }
  form.cap(prev,sides,false)
}
// Loft two elliptical sections. Endpoints are section centers, local +Z
// is the section normal, and sizes are radii in each section's own XY plane.
pub fn loft(a:Transform,b:Transform,ra:vec2,rb:vec2,steps:i32,sides:i32) {
  let direction=b.pos-a.pos
  let axis=vec3(0.0,0.0,1.0)
  require(steps>=1 && sides>=3,"loft requires at least 1 span and 3 sides")
  require(dot(direction,a.rot*axis)>0.000001 && dot(direction,b.rot*axis)>0.000001,"loft sections must face along the path")
  var prev=0
  for i in 0..steps+1 {
    let t=f32(i)/f32(steps)
    let basis=transform(mix(a.pos,b.pos,t),slerp(a.rot,b.rot,t),mix(a.scale,b.scale,t))
    let row=form.ellipse(basis,mix(ra,rb,t),sides)
    if i==0 {form.cap(row,sides,true)} else {form.bridge(prev,row,sides,true,false)}
    prev=row
  }
  form.cap(prev,sides,false)
}
