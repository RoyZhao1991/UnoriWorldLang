// Continuous profiles and indexed sections. Each section is one contiguous
// run of vertices. The caller can vary the spine, twist or section at will.
use p from "std/profile"

// Maximum radial difference between a circle and an inscribed polygon.
// ceil(pi * sqrt(r/(2e))) follows from 1-cos(x) <= x*x/2.
// Round up to complete quadrants so an axial contact stays exact.
pub fn circleSteps(radius:f32,error:f32)->i32 {
  require(radius>0.0 && error>0.0,"circle requires positive radius and tolerance")
  let groups=ceil(0.25*PI*sqrt(radius/(2.0*error)))
  require(groups<=16383.0,"circle tolerance exceeds the section budget")
  return 4*max(1,i32(groups))
}

pub fn bridge(a:i32,b:i32,n:i32,closed:bool,reverse:bool) {
  require(n>=2 && (!closed || n>=3),"bridge needs at least two points, three for a loop")
  let edges=if closed { n } else { n-1 }
  for i in 0..edges {
    let j=if i+1==n { 0 } else { i+1 }
    if reverse { quad(a+i,b+i,b+j,a+j) } else { quad(a+i,a+j,b+j,b+i) }
  }
}
pub fn cap(a:i32,n:i32,reverse:bool) {
  require(n>=3,"a convex end cap needs three or more points")
  for i in 1..n-1 {
    if reverse { tri(a,a+i+1,a+i) } else { tri(a,a+i,a+i+1) }
  }
}
// Sweeps along local Z, positive winding viewed from +Z. Ring start is +X.
pub fn ellipse(t:Transform,r:vec2,n:i32)->i32 {
  require(n>=3 && min(r.x,r.y)>0.0,"invalid ellipse radius or sample count")
  var start=0
  for i in 0..n {
    let xy=p.point(f32(i)/f32(n)).yx*r
    let k=vert(transform_point(t,vec3(xy,0.0)))
    if i==0 { start=k }
  }
  return start
}
pub fn between(a:vec3,b:vec3)->Transform {
  require(distance(a,b)>0.000001,"a sweep needs two distinct endpoints")
  return transform(a,rotation_between(vec3(0.0,0.0,1.0),normalize(b-a)),vec3(1.0))
}
pub fn rod(a:vec3,b:vec3,ra:f32,rb:f32,n:i32) {
  let basis=between(a,b)
  let start=ellipse(basis,vec2(ra),n)
  let end=ellipse(transform(b,basis.rot,vec3(1.0)),vec2(rb),n)
  bridge(start,end,n,true,false)
  cap(start,n,true)
  cap(end,n,false)
}
// Cross section of a round-cornered rectangle. Uniform samples on each arc,
// exactly one edge between adjacent arcs, no redundant collinear samples.
pub fn section(t:Transform,h:vec2,r:f32,sub:i32)->i32 {
  require(sub>=1 && r>0.0 && r<min(h.x,h.y),"corner radius must fit inside the section")
  var start=0
  for i in 0..4*(sub+1) {
    let u=f32(i/(sub+1))*0.25+f32(i%(sub+1))/(8.0*f32(sub))
    let xy=p.rounded(u,h.yx,r).yx
    let k=vert(transform_point(t,vec3(xy,0.0)))
    if i==0 { start=k }
  }
  return start
}
pub fn at(t:Transform,z:f32)->Transform { return transform_mul(t,translate(vec3(0.0,0.0,z))) }
// Outer half-extents, planar corner radius, end bevel.
pub fn bezel(t:Transform,h:vec3,r:f32,b:f32,sub:i32) {
  require(b>0.0 && b<r && b<h.z,"bevel must be smaller than the corner radius and half-depth")
  let n=4*(sub+1)
  let a=section(at(t,-h.z),h.xy-vec2(b),r-b,sub)
  let c=section(at(t,-h.z+b),h.xy,r,sub)
  let d=section(at(t,h.z-b),h.xy,r,sub)
  let e=section(at(t,h.z),h.xy-vec2(b),r-b,sub)
  cap(a,n,true)
  bridge(a,c,n,true,false)
  bridge(c,d,n,true,false)
  bridge(d,e,n,true,false)
  cap(e,n,false)
}
// Cut a circular opening out of the bottom of a height profile. Use two
// boundary samples at each end for a vertical return below the centre line.
pub fn round_cut(d:f32,y:f32,r:f32,base:f32)->f32 {
  if abs(d)>r { return base }
  return max(base,y+sqrt(max(0.0,r*r-d*d)))
}
// A point on an oriented circular sweep. Supply the guide axis explicitly
// for a continuous frame even on straight portions of a curve.
pub fn loopAt(center:vec3,tangent:vec3,guide:vec3,r:f32,n:i32)->i32 {
  let a=cross(guide,tangent)
  require(dot(a,a)>0.0000000001,"the sweep guide is parallel to the tangent")
  require(r>0.0 && n>=3,"invalid sweep section")
  let x=normalize(a)*r
  let y=cross(normalize(tangent),x)
  var start=0
  for i in 0..n {
    let q=p.point(f32(i)/f32(n))
    let k=vert(center+x*q.y+y*q.x)
    if i==0 { start=k }
  }
  return start
}
// Link one path sample to its predecessor. A negative predecessor begins a strip.
pub fn ribbon(prev:i32,a:vec3,b:vec3,reverse:bool)->i32 {
  let k=vert(a)
  vert(b)
  if prev>=0 { bridge(prev,k,2,false,reverse) }
  return k
}

// Revolution around +Z and a sleeve with square shoulders.
pub fn ring(d:f32,r:f32,n:i32)->i32 { return ellipse(translate(vec3(0.0,0.0,d)),vec2(r),n) }
pub fn band(z:f32,r:f32,depth:f32,thick:f32,n:i32){
  require(depth>0.0 && thick>0.0 && thick<r,"a hollow band needs a positive wall thinner than its radius")
  let a=ring(z-depth,r,n)
  let b=ring(z,r,n)
  let c=ring(z,r-thick,n)
  let d=ring(z-depth,r-thick,n)
  bridge(a,b,n,true,false)
  bridge(b,c,n,true,false)
  bridge(c,d,n,true,false)
  bridge(d,a,n,true,false)
}

// Incremental lathe around Y. Supply (height, radius) rings bottom to top.
// Start with a negative index. Pass the returned ring to continue the profile.
pub fn turn(prev:i32,section:vec2,n:i32)->i32 {
  let r=axis_angle(vec3(1.0,0.0,0.0),-90deg)
  let t=Transform{pos:vec3(0.0,section.x,0.0),rot:r}
  let k=ellipse(t,vec2(section.y),n)
  if prev>=0 { bridge(prev,k,n,true,false) }
  return k
}

// Solid centered at c. h gives the three half-extents.
pub fn box(c: vec3, h: vec3, turn: quat) {
  var first = 0
  for i in 0..8 {
    let v = vert(c + turn * (h * vec3(f32(i & 1) * 2.0 - 1.0, f32((i >> 1) & 1) * 2.0 - 1.0, f32((i >> 2) & 1) * 2.0 - 1.0)))
    if i == 0 { first = v }
  }
  quad(first + 4, first + 5, first + 7, first + 6)
  quad(first + 1, first, first + 2, first + 3)
  quad(first, first + 4, first + 6, first + 2)
  quad(first + 5, first + 1, first + 3, first + 7)
  quad(first + 6, first + 7, first + 3, first + 2)
  quad(first, first + 1, first + 5, first + 4)
}
