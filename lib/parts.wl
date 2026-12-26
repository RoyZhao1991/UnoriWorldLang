// Shared fabrication primitives. No world axes, finishes or draw calls
// imposed on the caller. Bake once in a mesh and instance it with place.
use f from "std/form"
use p from "std/profile"

// Open frame, local XY, both faces centered around Z zero.
pub fn frame(t:Transform,h:vec3,corner:f32,wall:f32,steps:i32) {
  require(wall>0.0 && wall<corner && h.z>0.0,"frame wall must fit the corner and depth must be positive")
  let n=4*(steps+1)
  let a=f.section(f.at(t,-h.z),h.xy,corner,steps)
  let b=f.section(f.at(t,h.z),h.xy,corner,steps)
  let c=f.section(f.at(t,h.z),h.xy-vec2(wall),corner-wall,steps)
  let d=f.section(f.at(t,-h.z),h.xy-vec2(wall),corner-wall,steps)
  f.bridge(a,b,n,true,false)
  f.bridge(b,c,n,true,false)
  f.bridge(c,d,n,true,false)
  f.bridge(d,a,n,true,false)
}
// Raised hub with tapered shoulders, around local +Z.
pub fn hub(t:Transform,r:f32,depth:f32,lip:f32,n:i32) {
  require(lip>0.0 && lip<min(depth*0.5,r),"hub lip exceeds the radius or half-depth")
  let a=f.ellipse(t,vec2(r-lip),n)
  let b=f.ellipse(f.at(t,lip),vec2(r),n)
  let c=f.ellipse(f.at(t,depth-lip),vec2(r),n)
  let d=f.ellipse(f.at(t,depth),vec2(r-lip),n)
  f.cap(a,n,true)
  f.bridge(a,b,n,true,false)
  f.bridge(b,c,n,true,false)
  f.bridge(c,d,n,true,false)
  f.cap(d,n,false)
}
// Sample the exact same spine for brackets and beams. x is the signed
// local coordinate along the span.
pub fn bowHeight(x:f32,halfSpan:f32,rise:f32)->f32 {
  let u=abs(x)/halfSpan
  let a=vec3(0.0,rise,0.0)
  let z=vec3(0.0)
  return p.fair(u,a,z,z,z,z,z).y
}
// Curved beam in local XY with a rectangular section. Endpoints and
// center meet horizontal continuations with zero curvature.
pub fn bow(t:Transform,halfSpan:f32,rise:f32,h:vec2,steps:i32) {
  require(steps>=3 && halfSpan>0.0 && min(h.x,h.y)>0.0,"a bow needs a span, half-height, half-depth and at least three intervals per side")
  var prev= -1
  for i in 0..steps*2+1 {
    let u=f32(i)/f32(steps)-1.0
    let x=halfSpan*u
    let q=vec3(x,bowHeight(x,halfSpan,rise),0.0)
    let a=vert(transform_point(t,q+vec3(0.0,h.x,h.y)))
    vert(transform_point(t,q+vec3(0.0,-h.x,h.y)))
    vert(transform_point(t,q+vec3(0.0,-h.x,-h.y)))
    vert(transform_point(t,q+vec3(0.0,h.x,-h.y)))
    if prev<0 { f.cap(a,4,true) } else { f.bridge(prev,a,4,true,false) }
    prev=a
  }
  f.cap(prev,4,false)
}
// Bend a hollow or open-ended run through cubic control points. The fixed
// guide must be transverse to every tangent. Use a common tangent at joins.
pub fn pipe(a:vec3,b:vec3,c:vec3,d:vec3,guide:vec3,r:f32,steps:i32,n:i32) {
  require(steps>=2,"pipe needs at least two intervals")
  var prev= -1
  for i in 0..steps+1 {
    let u=f32(i)/f32(steps)
    let m=mix(b,c,u)
    let v=mix(mix(a,b,u),m,u)
    let w=mix(m,mix(c,d,u),u)
    let start=f.loopAt(mix(v,w,u),w-v,guide,r,n)
    if prev>=0 { f.bridge(prev,start,n,true,false) }
    prev=start
  }
}
