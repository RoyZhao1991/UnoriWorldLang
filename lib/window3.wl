// Fixed-capacity history of vec3 observations. Age advances only on push.
@option(1)
pub const CAPACITY:i32=32
state points:[vec3;CAPACITY]=[vec3(0.0);CAPACITY]
state next:i32=0
state used:i32=0

pub fn size()->i32{return used}
pub fn clear(){next=0;used=0}
pub fn push(point:vec3){
  points[next]=point
  next+=1
  if next==CAPACITY{next=0}
  if used<CAPACITY{used+=1}
}
/// Newest is age zero. Outside [0,size()) return zero, never stale data.
pub fn recent(age:i32)->vec3{
  if age<0 || age>=used{return vec3(0.0)}
  let slot=next-1-age
  return points[if slot<0{slot+CAPACITY}else{slot}]
}

pub struct Result {
  count:i32=0, mean:vec3=vec3(0.0), nearest:vec3=vec3(0.0),
  age:i32= -1, distance2:f32= -1.0
}
/// One read-only scan. Equal squared distances prefer the newest sample.
/// Empty histories report age and distance2 as -1.
pub fn query(target:vec3)->Result{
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
