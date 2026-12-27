// Camera geometry in local metres. Orientation looks along local -Z with +Y up.
use m from "std/motion"
const FWD:vec3=vec3(0.0,0.0,-1.0)
const UP:vec3=vec3(0.0,1.0,0.0)
pub struct Lens {focus:f32, focal:f32}
pub struct Ball {center:vec3,radius:f32=0.0}
pub struct Pin {center:vec3,weight:f32=1.0}

pub fn spline(a:vec3,b:vec3,c:vec3,d:vec3,u:f32)->vec3{
  let t=saturate(u)
  return b+0.5*t*((c-a)+t*((2.0*a-5.0*b+4.0*c-d)+t*(3.0*(b-c)+d-a)))
}
/// Arc length in metres, using a 32-chord table for the B..C segment.
pub fn distanceAlong(a:vec3,b:vec3,c:vec3,d:vec3)->f32{
  var lengthSum=0.0
  var prev=b
  for i in 1..33{
    let cur=spline(a,b,c,d,f32(i)/32.0)
    lengthSum+=distance(prev,cur)
    prev=cur
  }
  return lengthSum
}
/// Sample a Catmull-Rom segment by fraction of travelled distance.
pub fn path(a:vec3,b:vec3,c:vec3,d:vec3,u:f32)->vec3{
  if u<=0.0{return b}
  if u>=1.0{return c}
  var remain=distanceAlong(a,b,c,d)*u
  var prev=b
  for i in 1..33{
    let cur=spline(a,b,c,d,f32(i)/32.0)
    let span=distance(prev,cur)
    if remain<=span && span>0.0{
      return spline(a,b,c,d,(f32(i-1)+remain/span)/32.0)
    }
    remain-=span
    prev=cur
  }
  return c
}
pub fn predict(p:m.Point,accel:vec3,ahead:f32)->m.Point{
  let t=max(ahead,0.0)
  return m.Point{pos:p.pos+t*p.velocity+0.5*t*t*accel,velocity:p.velocity+t*accel}
}
/// Target sample at the end of the step. Use a fixed-step simulation clock.
pub fn follow(eye:m.Point,goal:m.Point,offset:vec3,rate:f32,dt:f32)->m.Point{
  return m.guide(eye,goal.pos+offset,goal.velocity,vec3(0.0),0.5,rate,dt)
}
/// uv measured from the top left. height is parallel to the screen, coverage is a fraction of its height.
pub fn frame(target:vec3,orientation:quat,fov:f32,aspect:f32,uv:vec2,height:f32,coverage:f32)->Camera{
  let theta=clamp(fov,0.001,PI-0.001)
  let half=max(height,1.0e-8)/(2.0*max(coverage,1.0e-6))
  let depth=half/tan(theta*0.5)
  let drift=vec3((2.0*uv.x-1.0)*aspect*half,(1.0-2.0*uv.y)*half,-depth)
  let eye=target-orientation*drift
  return Camera{eye:eye,look:eye+orientation*(FWD*depth),up:orientation*UP,fov:theta,near:depth*0.001,range:depth*100.0}
}
/// Closest sphere containing both bounds. Fold over all targets to frame a set.
pub fn enclose(a:Ball,b:Ball)->Ball{
  let size=distance(a.center,b.center)
  if size+b.radius<=a.radius{return a}
  if size+a.radius<=b.radius{return b}
  let r=0.5*(a.radius+b.radius+size)
  return Ball{center:mix(a.center,b.center,(r-a.radius)/size),radius:r}
}
/// Target a sphere's projected diameter including perspective foreshortening.
pub fn group(bounds:Ball,orientation:quat,fov:f32,aspect:f32,coverage:f32)->Camera{
  let frac=max(0.0001,coverage*min(1.0,aspect))
  let theta=clamp(fov,0.001,PI-0.001)
  let tangent=tan(theta*0.5)*frac
  let radius=max(bounds.radius,1.0e-8)
  let depth=radius*sqrt(1.0+1.0/(tangent*tangent))
  let eye=bounds.center-orientation*(FWD*depth)
  return Camera{eye:eye,look:bounds.center,up:orientation*UP,fov:theta,near:max(radius*0.000001,(depth-radius)*0.1),range:depth*100.0}
}
/// Weighted framing target. Animate nonnegative weights continuously for hand-offs.
pub fn combine(a:Pin,b:Pin)->Pin{
  let sum=max(0.0,a.weight)+max(0.0,b.weight)
  if sum==0.0{return Pin{center:a.center,weight:0.0}}
  return Pin{center:mix(a.center,b.center,max(0.0,b.weight)/sum),weight:sum}
}
/// Parallel transport preserves the previous roll when crossing the vertical.
pub fn transport(last:quat,direction:vec3,rollDelta:f32)->quat{
  if dot(direction,direction)<1.0e-24{return last}
  let aim=normalize(direction)
  let prev=last*FWD
  var align=rotation_between(prev,aim)
  if dot(prev,aim)< -0.9999{
    align=rotation_between(-prev,aim)*axis_angle(last*UP,PI)
  }
  return quat_normalize(axis_angle(aim,rollDelta)*align*last)
}
/// Sweep a spherical eye from start to goal. Stop before the first impact, even at high speeds.
/// Also useful as a boom constraint, with start at the tracked object and goal at the eye.
pub fn sweep(start:vec3,goal:vec3,obstacle:Ball,clearance:f32)->vec3{
  let radius=max(0.0,obstacle.radius+clearance)
  let delta=goal-start
  let offset=start-obstacle.center
  let span=length(delta)
  let gap=dot(offset,offset)-radius*radius
  if gap<0.0{
    let radial=goal-obstacle.center
    if length(radial)>1.0e-12{return obstacle.center+normalize(radial)*max(length(radial),radius)}
    return obstacle.center+UP*radius
  }
  if span<=1.0e-12{return goal}
  let dir=delta/span
  let toward= -dot(dir,offset)
  if toward<=0.0{return goal}
  let ortho=offset+dir*toward
  let disc=radius*radius-dot(ortho,ortho)
  if disc<=0.0{return goal}
  let hit=gap/(toward+sqrt(disc))
  if hit>=span{return goal}
  return start+dir*max(0.0,hit-radius*0.0001)
}
/// Combine line-of-sight shortening with a swept movement constraint.
pub fn avoid(previous:vec3,desired:vec3,target:vec3,obstacle:Ball,clearance:f32)->vec3{
  let visible=sweep(target,desired,obstacle,clearance)
  let stop=sweep(previous,visible,obstacle,clearance)
  if dot(stop-visible,stop-visible)==0.0{return visible}
  // Movement hit the obstacle. The first contact can be on its far side
  // as seen by the target. Retract on the visible arm until the eye can
  // reach it directly. If the target itself is blocked, keep the swept
  // stop instead of jumping to the far side of the obstacle.
  let anchor=sweep(previous,target,obstacle,clearance)
  if dot(anchor-target,anchor-target)>0.0{return stop}
  var lo=0.0
  var hi=1.0
  var safe=previous
  for i in 0..14{
    let u=(lo+hi)*0.5
    let point=mix(target,visible,u)
    let hit=sweep(previous,point,obstacle,clearance)
    if dot(hit-point,hit-point)==0.0{lo=u;safe=point}
    else {hi=u}
  }
  return safe
}
/// Track positive axial focus in metres and lens focal length in mm.
pub fn focus(last:Lens,eye:vec3,forward:vec3,target:vec3,mm:f32,rate:f32,dt:f32)->Lens{
  let k=1.0-exp(-max(rate,0.0)*max(dt,0.0))
  let z=max(1.0e-7,dot(forward,target-eye))
  return Lens{focus:mix(last.focus,z,k),focal:mix(last.focal,max(mm,0.001),k)}
}
pub fn vfov(lens:Lens,sensorHeight:f32)->f32{
  return 2.0*atan(max(0.001,sensorHeight)/(2.0*max(0.001,lens.focal)))
}
