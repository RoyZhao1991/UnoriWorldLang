// Integer addresses plus a small metre offset. Choose a power of two as block size.
@option(0.000001)
pub const BLOCK:f32=1024.0
pub struct Address {x:i32=0,y:i32=0,z:i32=0,local:vec3=vec3(0.0)}
pub struct Frame {anchor:Address,orientation:quat=NO_ROTATION,unit:f32=1.0}
pub struct Budget {model:f32,material:f32,particles:f32,lights:f32}

/// Canonical local offsets are in [-BLOCK/2, BLOCK/2). Move the eye in short steps.
pub fn move(p:Address,delta:vec3)->Address{
  let d=p.local+delta
  let shift=floor(d/BLOCK+vec3(0.5))
  return Address{x:p.x+i32(shift.x),y:p.y+i32(shift.y),z:p.z+i32(shift.z),local:d-shift*BLOCK}
}
/// Subtract cells before float conversion. Fold local differences inward at a boundary.
fn relativeAxis(a:i32,b:i32,p:f32,q:f32)->f32{
  // Opposite-sign addresses may exceed the signed difference range.
  if (a>1073741823 && b<0) || (a< -1073741824 && b>0) || (b>1073741823 && a<0) || (b< -1073741824 && a>0){
    return (f32(a)-f32(b))*BLOCK+(p-q)
  }
  let n=a-b
  if n==1{return (0.5*BLOCK+p)+(0.5*BLOCK-q)}
  if n== -1{return (p-0.5*BLOCK)-(q+0.5*BLOCK)}
  return f32(n)*BLOCK+(p-q)
}
pub fn offset(p:Address,origin:Address)->vec3{
  return vec3(relativeAxis(p.x,origin.x,p.local.x,origin.local.x),
              relativeAxis(p.y,origin.y,p.local.y,origin.local.y),
              relativeAxis(p.z,origin.z,p.local.z,origin.local.z))
}
pub fn placeAt(parent:Frame,at:vec3)->Address{
  return move(parent.anchor,parent.orientation*(parent.unit*at))
}
/// Embed a local frame. relativeUnit is a positive uniform scale relative to its parent.
pub fn nested(parent:Frame,at:vec3,rot:quat,relativeUnit:f32)->Frame{
  return Frame{anchor:placeAt(parent,at),orientation:quat_normalize(parent.orientation*rot),unit:parent.unit*relativeUnit}
}
pub fn local(frame:Frame,p:Address)->vec3{
  return conjugate(frame.orientation)*offset(p,frame.anchor)/frame.unit
}
/// Resolve directly to a renderer transform in the floating view coordinates.
pub fn resolve(viewFrame:Frame,node:Frame)->Transform{
  return transform(local(viewFrame,node.anchor),conjugate(viewFrame.orientation)*node.orientation,vec3(node.unit/viewFrame.unit))
}
/// Exponential magnification with C2 endpoint easing; paces decades equally.
pub fn units(start:f32,end:f32,u:f32)->f32{
  if u<=0.0{return start}
  if u>=1.0{return end}
  // Evaluate the quintic at the nearer endpoint. The expanded polynomial
  // at u close to one can reverse a long zoom after f32 cancellation.
  let s=min(u,1.0-u)
  let t=s*s*s*(10.0+s*(6.0*s-15.0))
  let span=log(end)-log(start)
  if u<=0.5{return start*exp(span*t)}
  return end*exp(-span*t)
}
/// Screen-space error with separate thresholds for four systems.
pub fn detail(pixels:f32,limits:Budget,fadeWidth:f32)->Budget{
  let w=max(fadeWidth,0.001)
  return Budget{model:smoothstep(limits.model-w,limits.model+w,pixels),
    material:smoothstep(limits.material-w,limits.material+w,pixels),
    particles:smoothstep(limits.particles-w,limits.particles+w,pixels),
    lights:smoothstep(limits.lights-w,limits.lights+w,pixels)}
}
