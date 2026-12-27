// Consume compile-time sample_mesh records and match_samples relations
// in either the simulation or shader stages.
use c from "std/change"
pub struct Link {source:i32,target:i32,sourceCopies:i32,targetCopies:i32}
pub fn decode(pair:vec4)->Link{
  return Link{source:i32(pair.x),target:i32(pair.y),sourceCopies:i32(pair.z),targetCopies:i32(pair.w)}
}
/// Sum of weights is one at every phase, including unequal point counts.
pub fn mass(pair:vec4,leftCount:i32,rightCount:i32,t:f32)->f32{
  let a=1.0/(max(1.0,pair.z)*f32(max(1,leftCount)))
  let b=1.0/(max(1.0,pair.w)*f32(max(1,rightCount)))
  return mix(a,b,saturate(t))
}
/// Weight relative to one unduplicated point, useful for additive opacity.
pub fn contribution(pair:vec4,t:f32)->f32{
  return mix(1.0/max(1.0,pair.z),1.0/max(1.0,pair.w),saturate(t))
}
/// Endpoints and first two time derivatives remain continuous with a bend.
pub fn path(a:vec3,b:vec3,bend:vec3,phase:f32)->vec3{
  let t=c.ease(phase)
  if t<=0.0{return a}
  if t>=1.0{return b}
  return mix(a,b,t)+(4.0*t*(1.0-t))*bend
}
/// Layer weights for model, wireframe, silhouette and points. The phase
/// spans three intervals. A backward traversal reconstructs the model.
pub fn layers(phase:f32)->vec4{
  let p=saturate(phase)*3.0
  let a=c.ease(p)
  let b=c.ease(p-1.0)
  let d=c.ease(p-2.0)
  return vec4(1.0-a,a-b,b-d,d)
}
