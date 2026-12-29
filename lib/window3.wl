// Fixed-capacity history of vec3 observations. Age advances only on push.
@option(1)
pub const CAPACITY:i32=32
use samples from "std/window" with {Item:vec3,CAPACITY:CAPACITY}
pub fn size()->i32{return samples.size()}
pub fn clear(){samples.clear()}
pub fn push(point:vec3){samples.push(point)}
/// Newest is age zero. Outside [0,size()) return zero, never stale data.
pub fn recent(age:i32)->vec3{return samples.recent(age)}

pub struct Result {
  count:i32=0, mean:vec3=vec3(0.0), nearest:vec3=vec3(0.0),
  age:i32= -1, distance2:f32= -1.0
}
/// One read-only scan. Equal squared distances prefer the newest sample.
/// Empty histories report age and distance2 as -1.
pub fn query(target:vec3)->Result{
  let used=size()
  var result=Result{count:used}
  if used==0{return result}
  var sum=vec3(0.0)
  for i in 0..used{
    let point=recent(i)
    sum+=point
    let delta=point-target
    let d=dot(delta,delta)
    if i==0 || d<result.distance2{
      result.nearest=point
      result.age=i
      result.distance2=d
    }
  }
  result.mean=sum/f32(used)
  return result
}
