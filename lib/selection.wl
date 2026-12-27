// Pure WL selection predicates. Screen coordinates are measured from the
// optical axis in half viewport heights, with Y up, as in pointer events.
pub fn project(eye:vec3,forward:vec3,up:vec3,tanHalfFov:f32,p:vec3)->vec3{
  let f=normalize(forward)
  let r=normalize(cross(f,up))
  let d=p-eye
  let z=dot(d,f)
  return vec3(vec2(dot(d,r),dot(d,cross(r,f)))/max(0.0000001,z*tanHalfFov),z)
}
pub fn rect(p:vec2,a:vec2,b:vec2)->bool{
  return p.x>=min(a.x,b.x) && p.x<=max(a.x,b.x) && p.y>=min(a.y,b.y) && p.y<=max(a.y,b.y)
}
/// Toggle parity for every true edge. Horizontal edges never cross.
pub fn crossing(p:vec2,a:vec2,b:vec2)->bool{
  if (a.y>p.y)==(b.y>p.y){return false}
  return p.x<a.x+(p.y-a.y)*(b.x-a.x)/(b.y-a.y)
}
pub fn matches(flags:i32,required:i32,value:f32,low:f32,high:f32)->bool{
  return (flags & required)==required && value>=low && value<=high
}
/// A hit stores ID, ray distance, and two user values. A negative ID is empty.
pub fn miss()->vec4{return vec4(-1.0,0.0,0.0,0.0)}
pub fn nearest(a:vec4,b:vec4)->vec4{
  if b.x<0.0{return a}
  if a.x<0.0 || b.y<a.y || (b.y==a.y && b.x<a.x){return b}
  return a
}
/// Double-sided Moller-Trumbore. z,w are the weights of vertices b,c.
pub fn triangle(id:i32,o:vec3,d:vec3,a:vec3,b:vec3,c:vec3,lo:f32,hi:f32)->vec4{
  let ab=b-a
  let ac=c-a
  let n=cross(d,ac)
  let det=dot(ab,n)
  if abs(det)<=0.0000001*length(ab)*length(n){return miss()}
  let q=o-a
  let u=dot(q,n)/det
  if u<0.0 || u>1.0{return miss()}
  let v0=cross(q,ab)
  let v=dot(d,v0)/det
  if v<0.0 || u+v>1.0{return miss()}
  let t=dot(ac,v0)/det
  if t<lo || t>hi{return miss()}
  return vec4(f32(id),t,u,v)
}
/// Ray direction and surface normal must be unit vectors. The normal points
/// into the incident medium. A zero result indicates total internal reflection.
pub fn transmit(d:vec3,n:vec3,ratio:f32)->vec3{
  let c= -dot(d,n)
  let k=1.0-ratio*ratio*(1.0-c*c)
  if k<0.0{return vec3(0.0)}
  return normalize(ratio*d+(ratio*c-sqrt(k))*n)
}
pub fn current(id:i32,generation:i32,record:vec4)->bool{
  return id>=0 && record.x==f32(id) && record.z==f32(generation)
}
