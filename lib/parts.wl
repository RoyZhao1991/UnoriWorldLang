// Shared fabrication primitives. No world axes, finishes or draw calls
// imposed on the caller. Bake once in a mesh and instance it with place.
use noise from "std/noise"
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

// A two-sided, tapered blade with an independent [0,1] x [-1,1] chart.
// The local normal is oriented towards the viewer by the sheet material.
fn vane(root:vec3,span:vec3,halfWidth:vec3,bend:vec3) {
  // Quadratic centreline. Taper and longitudinal normal use the same parameter.
  let edge=normalize(halfWidth)*0.26
  // Maximum chord error of this quadratic is |bend|/steps². Subdivide
  // only until the error is small relative to the local half-width.
  let steps=max(2,i32(ceil(sqrt(length(bend)/max(0.000001,0.19*length(halfWidth))))))
  var last= -1
  for j in 0..steps {
    let t=f32(j)/f32(steps)
    let p=root+span*t+bend*(4.0*t*(1.0-t))
    let w=(0.69+1.76*t)*(1.0-t*t)*(1.0-0.61*t)
    let n=normalize(cross(span+bend*(4.0-8.0*t),halfWidth))
    let k=vert_full(p-halfWidth*w,normalize(n-edge),vec2(t,-w))
    vert_full(p+halfWidth*w,normalize(n+edge),vec2(t,w))
    if j>0{quad(last,k,k+1,last+1)}
    last=k
  }
  let tip=vert_full(root+span,normalize(cross(span-4.0*bend,halfWidth)),vec2(1.0,0.0))
  tri(last,tip,last+1)
}
// Use a two_sided material. Paired vanes along a quadratic spine. Tip = root + run + bend.
// Length and orientation of wing give the spread. The seed controls asymmetry.
pub fn pinnae(root:vec3,run:vec3,bend:vec3,wing:vec3,count:i32,seed:i32) {
  require(count>=3 && count<=512,"use 3..512 pairs along a pinna")
  require(length(cross(run,wing))>0.000001 && length(cross(run+2.0*bend,wing))>0.000001,"pinna needs a transverse spread")
  let dt=1.0/f32(count)
  var prev= -1
  for i in 0..count+1{
    let t=f32(i)*dt
    let p=root+run*t+bend*(t*t)
    let w=wing*(0.048-0.038*t)
    let h=f.ribbon(prev,p-w,p+w,false)
    prev=h
    if i<count{
      for k in 0..2{
        let a=noise.hash(seed+17*i+k)
        let u=t+(0.28+0.41*a)*dt
        let d=run+bend*(2.0*u)
        let width=(0.27+0.73*sin(PI*sqrt(u)))*(0.88+a*0.21)
        let origin=root+run*u+bend*(u*u)
        let sweep=normalize(d)*length(wing)*(0.5+0.55*a+0.42*u)
        let side=wing*f32(2*k-1)
        let down=bend*(width*(0.051+0.108*a))
        let spread=side*(width*(0.82+0.46*noise.hash(seed+23*i+k)))
        let tilt=normalize(cross(spread,d))*(0.77*a-0.16)
        let transverse=(d+tilt*length(d))*(dt*(0.14+0.091*a))
        vane(origin,spread+sweep*width+down,transverse,-down*0.23)
      }
    }
  }
}
