/// 网格对齐。单位与 x 一致，半径不超过半个网格，非正值关闭吸附。
pub fn snap(x:f32,spacing:f32,radius:f32)->f32 {
  if spacing<=0.0 || radius<=0.0{return x}
  let center=round(x/spacing)*spacing
  return if abs(x-center)<=min(radius,0.5*spacing){center}else{x}
}
// Fixed-step prismatic or revolute joint. (position, velocity) may denote
// metres and m/s, or radians and rad/s with inertia in place of mass.
pub fn spring(s:vec2,goal:f32,mass:f32,stiffness:f32,damping:f32,accel:f32,dt:f32)->vec2 {
  let inv=1.0/max(mass,0.000001)
  let k=max(stiffness,0.0)*inv
  let v=(s.y+dt*(accel+k*(goal-s.x)))/(1.0+dt*(max(0.0,damping)*inv+dt*k))
  return vec2(s.x+dt*v,v)
}
// Unilateral stops with restitution. A velocity pointing away from the
// contacting face must survive a projection back onto the allowed span.
pub fn stop(s:vec2,lo:f32,hi:f32,bounce:f32)->vec2 {
  if hi<=lo {return vec2(lo,0.0)}
  if s.x<lo {return vec2(lo,max(s.y,-s.y*saturate(bounce)))}
  if s.x>hi {return vec2(hi,min(s.y,-s.y*saturate(bounce)))}
  return s
}
pub fn rail(s:vec2,goal:f32,span:vec2,kg:f32,k:f32,zeta:f32,restitution:f32,dt:f32)->vec2 {
  let target=clamp(goal,span.x,span.y)
  let damping=2.0*zeta*sqrt(max(0.0,kg*k))
  let step=spring(s,target,kg,k,damping,0.0,dt)
  if abs(step.x-target)<0.000002 && abs(step.y)<0.00002 {return vec2(target,0.0)}
  return stop(step,span.x,span.y,restitution)
}
// Ray in world coordinates from a pointer measured in half screen heights.
pub fn ray(cam:Camera,p:vec2)->vec3 {
  let f=normalize(cam.look-cam.eye)
  let r=normalize(cross(f,cam.up))
  return normalize(f+tan(cam.fov*0.5)*(p.x*r+p.y*cross(r,f)))
}
// Nearest point on a unit axis to the viewing ray. A parallel ray has no
// unique solution, so return the current handle coordinate in that case.
pub fn coordinate(eye:vec3,dir:vec3,base:vec3,axis:vec3,fallback:f32)->f32 {
  let u=dot(dir,axis)
  if 1.0-u*u<0.0001 {return fallback}
  let v=eye-base
  return (dot(v,axis)-dot(v,dir)*u)/(1.0-u*u)
}
pub const MISS:f32=1.0e20
// Local +Z spindle, annular end faces and both walls. Inner zero is solid.
pub fn sleeve(o:vec3,d:vec3,inner:f32,outer:f32,h:f32)->f32 {
  var t=MISS
  if abs(d.z)>0.000001 {
    for j in 0..2 {
      let p=((2.0*f32(j)-1.0)*h-o.z)/d.z
      let q=o.xy+d.xy*p
      let r=dot(q,q)
      if p>=0.0 && r>=inner*inner && r<=outer*outer {t=min(t,p)}
    }
  }
  let a=dot(d.xy,d.xy)
  if a<0.000000001 {return t}
  let b=dot(o.xy,d.xy)
  for j in 0..2 {
    let r=if j==0 {outer} else {inner}
    let disc=b*b-a*(dot(o.xy,o.xy)-r*r)
    if disc>=0.0 && r>0.0 {
      for i in 0..2 {
        let p=(-b+(2.0*f32(i)-1.0)*sqrt(disc))/a
        if p>=0.0 && abs(o.z+p*d.z)<=h {t=min(t,p)}
      }
    }
  }
  return t
}
pub fn cuboid(o:vec3,d:vec3,h:vec3)->f32 {
  var low= -MISS
  var high=MISS
  for i in 0..3 {
    let x=if i==0 {o.x} else {if i==1 {o.y} else {o.z}}
    let v=if i==0 {d.x} else {if i==1 {d.y} else {d.z}}
    let r=if i==0 {h.x} else {if i==1 {h.y} else {h.z}}
    if abs(v)<0.000001 {
      if abs(x)>r {return MISS}
    } else {
      let a=(-r-x)/v
      let b=( r-x)/v
      low=max(low,min(a,b))
      high=min(high,max(a,b))
    }
  }
  if low>high || high<0.0 {return MISS}
  return if low<0.0 {high} else {low}
}
// Double sided. Caller transforms the ray once for a rigid mesh.
pub fn triangle(o:vec3,d:vec3,a:vec3,b:vec3,c:vec3)->f32 {
  let u=b-a
  let v=c-a
  let n=cross(d,v)
  let det=dot(u,n)
  if abs(det)<0.00000001 {return MISS}
  let w=o-a
  let s=dot(w,n)/det
  if s<0.0 || s>1.0 {return MISS}
  let q=cross(w,u)
  let t=dot(d,q)/det
  if t<0.0 || s+t>1.0 {return MISS}
  let distance_=dot(v,q)/det
  return if distance_>=0.0 {distance_} else {MISS}
}
