// A normalized world direction makes t a world-space distance. Inverting
// nonuniform scale must preserve the parameter, so do not normalize again.
use s from "std/selection"
pub struct Ray {
  origin:vec3, direction:vec3, near:f32, far:f32, winding:f32
}
pub fn local(pose:Transform,origin:vec3,direction:vec3,near:f32,far:f32)->Ray{
  let z=pose.scale
  let r=pose.rot
  let norm2=dot(r.xyz,r.xyz)+r.w*r.w
  if z.x==0.0 || z.y==0.0 || z.z==0.0 || norm2<=1.0e-12 || dot(direction,direction)==0.0 {
    return Ray{origin:vec3(0.0),direction:vec3(0.0),near:1.0,far:0.0,winding:1.0}
  }
  let inv=conjugate(quat_normalize(r))
  let a=quat_rotate(inv,origin-pose.pos)/z
  let b=quat_rotate(inv,direction)/z
  return Ray{origin:a,direction:b,near:max(0.0,near),far:far,winding:if z.x*z.y*z.z<0.0 {-1.0} else {1.0}}
}
fn slab(range:vec2,o:f32,d:f32,lo:f32,hi:f32)->vec2{
  if d==0.0 {
    if o<lo || o>hi {return vec2(1.0,0.0)}
    return range
  }
  let a=(lo-o)/d
  let b=(hi-o)/d
  return vec2(max(range.x,min(a,b)),min(range.y,max(a,b)))
}
/// Clip against the finite ray segment, including parallel and inside cases.
pub fn overlaps(ray:Ray,lo:vec3,hi:vec3)->bool{
  if ray.near>ray.far {return false}
  let o=ray.origin
  let d=ray.direction
  let x=slab(vec2(ray.near,ray.far),o.x,d.x,lo.x,hi.x)
  if x.x>x.y{return false}
  let y=slab(x,o.y,d.y,lo.y,hi.y)
  if y.x>y.y{return false}
  let z=slab(y,o.z,d.z,lo.z,hi.z)
  return z.x<=z.y
}
/// Object, world distance, original face, facing (+1 front, -1 back).
pub fn face(ray:Ray,object:i32,index:i32,a:vec3,b:vec3,c:vec3)->vec4{
  let q=s.triangle(object,ray.origin,ray.direction,a,b,c,ray.near,ray.far)
  if q.x<0.0{return q}
  let front=if dot(cross(b-a,c-a),ray.direction)<0.0 {1.0} else {-1.0}
  return vec4(q.x,q.y,f32(index),front*ray.winding)
}
/// Deterministic order for reduction across instances and triangle ranges.
pub fn closer(a:vec4,b:vec4)->vec4{
  if a.x==b.x && a.y==b.y && b.z<a.z {return b}
  return s.nearest(a,b)
}
