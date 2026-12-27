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

// Elliptical arc swept by a round cross section. The axes span the ellipse
// plane. UVs are accumulated length and distance around the circumference.
// One ring per sample and analytic normals preserve highlights at every join.
pub fn arcTube(origin:vec3,u:vec3,v:vec3,begin:f32,end:f32,r:f32,error:f32) {
  sweepTube(origin,u,v,begin,end,r,error,false)
}
// Closed periodic chart. U is azimuth in turns, V is section angle in
// turns. Integral windings cross both duplicated seams without phase jumps.
pub fn loopTube(origin:vec3,u:vec3,v:vec3,r:f32,error:f32){
  sweepTube(origin,u,v,0.0,TAU,r,error,true)
}
fn sweepTube(origin:vec3,u:vec3,v:vec3,begin:f32,end:f32,r:f32,error:f32,periodic:bool) {
  let major=max(length(u),length(v))
  let minor=min(length(u),length(v))
  let turn=end-begin
  require(minor>0.000001 && abs(dot(u,v))<0.0001*major*minor,"arcTube needs orthogonal nonzero axes")
  require(turn>0.0 && turn<=2.0*PI && r>0.0 && r*major<minor*minor,"arcTube needs a positive arc and a radius below the minimum bend radius")
  let steps=max(2,i32(ceil(f32(circleSteps(major+r,error))*turn/(2.0*PI))))
  let sides=max(8,circleSteps(r,error))
  let axis=normalize(cross(u,v))
  var last=origin
  var previous= -1
  var distance_=0.0
  for j in 0..steps+1 {
    let angle=if j==steps && turn==2.0*PI {begin}else{begin+turn*f32(j)/f32(steps)}
    let a=cos(angle)
    let b=sin(angle)
    let center=origin+u*a+v*b
    let inward=normalize(cross(axis,v*a-u*b))
    if j>0 && !periodic{distance_+=distance(center,last)}
    var ringStart=0
    for k in 0..sides+1{
      let f=f32(k)/f32(sides)
      let t=if k==sides{0.0}else{2.0*PI*f}
      let normal=inward*cos(t)+axis*sin(t)
      let uv=if periodic {vec2(f32(j)/f32(steps),f)}else{vec2(distance_,2.0*PI*r*f)}
      let index=vert_full(center+r*normal,normal,uv)
      if k==0 {ringStart=index}
    }
    if previous>=0{bridge(previous,ringStart,sides+1,false,false)}
    last=center
    previous=ringStart
  }
}

// Filleted saddle joint for a stem meeting a perpendicular round tube.
// The centre of a rolling fillet lies on both offset cylinders. The two
// contact normals meet the stem and the mating tube without a hard ring.
// 'end' is on the receiving axis. U and V are distances in model units.
pub fn saddle(start:vec3,end:vec3,guide:vec3,r:f32,receiver:f32,fillet:f32,sides:i32,rows:i32){
  let h=distance(start,end)
  require(r>0.0 && receiver>r && fillet>0.0 && h>receiver+fillet,"saddle dimensions must fit both radii")
  require(sides>=3 && rows>0,"saddle needs a circumference and a blend")
  let axis=(end-start)/h
  let y=transverse(axis,guide)
  let x=cross(y,axis)
  var prev= -1
  for j in 0..rows+2{
    var first=0
    let mix_=f32(max(0,j-1))/f32(rows)
    for i in 0..sides+1{
      let angle=TAU*f32(i%sides)/f32(sides)
      let radial=x*cos(angle)+y*sin(angle)
      let lateral=(r+fillet)*sin(angle)
      let R=receiver+fillet
      let drop=sqrt(max(0.0,R*R-lateral*lateral))
      let normal=normalize(mix(radial,(y*lateral-axis*drop)/R,mix_))
      let origin=end+radial*(r+fillet)-axis*drop
      let point=if j==0{start+r*radial}else{origin-fillet*normal}
      let u=if j==0{0.0}else{h-drop+fillet*mix_*PI*0.5}
      let k=vert_full(point,normal,vec2(u,TAU*r*f32(i)/f32(sides)))
      if i==0{first=k}
    }
    if prev>=0{bridge(prev,first,sides+1,false,false)}
    prev=first
  }
}

fn transverse(axis:vec3,guide:vec3)->vec3{
  let v=cross(axis,guide)
  require(length(v)>0.000001,"tube guide must be transverse")
  return normalize(v)
}
// A flared socket, wide at start and tangent to a straight tube at end.
// Same chart orientation as saddle. End at U=0 for a continuous joint.
pub fn flare(start:vec3,end:vec3,guide:vec3,r:f32,lip:f32,sides:i32,rows:i32){
  let h=distance(start,end)
  require(h>0.000001 && r>0.0 && lip>=0.0 && sides>=3 && rows>=1,"invalid flare dimensions")
  let axis=(end-start)/h
  let y=transverse(axis,guide)
  let x=cross(y,axis)
  var prev= -1
  for j in 0..rows+1{
    let t=1.0-f32(j)/f32(rows)
    let point=end-(end-start)*t
    var first=0
    for i in 0..sides+1{
      let a=TAU*f32(i%sides)/f32(sides)
      let radial=x*cos(a)+y*sin(a)
      let n=normalize(radial+axis*(2.0*lip*t/h))
      let k=vert_full(point+radial*(r+lip*t*t),n,vec2(-h*t,TAU*r*f32(i)/f32(sides)))
      if i==0{first=k}
    }
    if prev>=0{bridge(prev,first,sides+1,false,false)}
    prev=first
  }
}
