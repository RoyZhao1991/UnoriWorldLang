// Rigid-body strip integration, SI units. Local y=0 is the design waterline.
// Ship parameters describe the same offsets used in the planked hull model.
use body from "std/motion"
pub struct Hull {
  length:f32=3.74, beam:f32=1.228, keel:f32=0.11, rise:f32=0.16,
  mass:f32=150.0, center:f32=0.11
}
pub struct Reading {
  liters:f32=0.0, buoyancy:f32=0.0, draft:f32=0.0, speed:f32=0.0,
  torque:vec3=vec3(0.0), wake:f32=0.0
}
pub fn beam(h:Hull,u:f32)->f32{return h.beam*0.5*(1.0-0.63518*u*u-0.26873*u*u*u)}
pub fn home(h:Hull,at:vec2)->body.Body{
  return body.Body{pos:vec3(at.x,h.center,at.y),mass:h.mass,inertia:vec3(1.14,1.24,0.19)*h.mass}
}
pub fn model(h:Hull,b:body.Body)->Transform{
  return transform(b.pos-b.rot*vec3(0.0,h.center,0.0),b.rot,vec3(1.0))
}
pub struct Step {next:body.Body,reading:Reading}

/// Integrate two compliant mooring lines and a soft dock fender in world space.
pub fn moor(b:body.Body,at:vec2,load:body.Impulse,dt:f32)->body.Impulse{
  let forward=b.rot*vec3(0.0,0.0,1.0)
  var force=load
  for i in 0..2{
    let signZ=f32(i)*2.0-1.0
    let arm=forward*(1.2*signZ)
    let p=b.pos+arm
    let v=body.velocityAt(b,arm)
    let stretch=p.xz-at-vec2(0.0,1.2*signZ)
    let restoring= -stretch*(83.0+190.0*smoothstep(0.52,1.26,length(stretch)))-v.xz*52.0
    let stop=max(0.0,p.x-at.x-0.42)
    let fender=if stop>0.0{3400.0*stop+260.0*max(0.0,v.x)}else{0.0}
    force=body.apply(force,arm,vec3(restoring.x-fender,0.0,restoring.y)*dt)
  }
  force.angular-=b.spin*vec3(57.0,25.0,22.0)*dt
  return force
}
