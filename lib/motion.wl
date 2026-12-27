// Motion and constraints in SI units. No renderer, emitter or medium dependencies.
pub struct Body {
  pos:vec3, velocity:vec3=vec3(0.0), rot:quat=NO_ROTATION, spin:vec3=vec3(0.0),
  mass:f32, inertia:vec3
}
pub const REST:Body=Body{pos:vec3(0.0),mass:0.0,inertia:vec3(0.0)}
pub struct Impulse { linear:vec3=vec3(0.0), angular:vec3=vec3(0.0) }
pub fn box(center:vec3,size:vec3,density:f32)->Body {
  let s=max(abs(size),vec3(0.0001))
  let m=max(0.000001,density*s.x*s.y*s.z)
  let d=s*s
  return Body{pos:center,mass:m,inertia:(d.yzx+d.zxy)*(m/12.0)}
}
pub fn sphere(center:vec3,radius:f32,density:f32)->Body {
  let m=max(0.000001,density*(4.0*PI/3.0)*radius*radius*radius)
  return Body{pos:center,mass:m,inertia:vec3(0.4*m*radius*radius)}
}
pub fn velocityAt(body:Body,arm:vec3)->vec3{return body.velocity+cross(body.spin,arm)}
pub fn apply(load:Impulse,arm:vec3,j:vec3)->Impulse{
  return Impulse{linear:load.linear+j,angular:load.angular+cross(arm,j)}
}
// Update world angular momentum, using the principal moments in the local frame.
fn world(rot:quat,diag:vec3,v:vec3)->vec3{return rot*(diag*(conjugate(rot)*v))}
pub fn integrate(body:Body,load:Impulse,accel:vec3,dt:f32)->Body{
  if dt<=0.0 || body.mass<=0.0{return body}
  var b=body
  b.velocity+=accel*dt+load.linear/b.mass
  b.pos+=b.velocity*dt
  let momentum=world(b.rot,b.inertia,b.spin)+load.angular
  let inv=vec3(1.0)/max(vec3(0.000000000001),b.inertia)
  let w=world(b.rot,inv,momentum)
  let speed=length(w)
  if speed>0.000001{b.rot=quat_normalize(axis_angle(w,speed*dt)*b.rot)}
  b.spin=world(b.rot,inv,momentum)
  return b
}
// 'target' is the desired position at the END of the step. Exact endpoints.
// The middle branch blends free motion and a critically damped moving spring.
// Moving targets include the frame velocity, so release keeps momentum.
pub struct Point {pos:vec3, velocity:vec3=vec3(0.0)}
pub fn guide(p:Point,target:vec3,drift:vec3,accel:vec3,weight:f32,rate:f32,dt:f32)->Point {
  if dt<=0.0{return p}
  if weight>=1.0{return Point{pos:target,velocity:drift}}
  let v=p.velocity+accel*dt
  let free=p.pos+v*dt
  if weight<=0.0 || rate<=0.0{return Point{pos:free,velocity:v}}
  let k=rate*weight/max(0.0001,1.0-weight)
  let u=v-drift
  let d=p.pos-(target-drift*dt)
  let c=u+d*k
  let decay=exp(-k*dt)
  return Point{pos:target+(d+c*dt)*decay,velocity:drift+(u-c*(k*dt))*decay}
}
