// Rigid assembly, evaluated at bake time. Frames describe mating axes in
// the same orientation. Use std/space.mate for unconstrained scaling.
use space from "std/space"

fn rigid(t:Transform) {
  require(distance(t.scale,vec3(1.0))<0.000001,"joint needs unit scale on each axis")
  require(abs(dot(t.rot.xyz,t.rot.xyz)+t.rot.w*t.rot.w-1.0)<0.00001,"joint needs a unit quaternion")
}
// Diametral clearance, both bounds inclusive. Negative limits allow a press fit.
pub fn fit(socket:Transform,bore:f32,plug:Transform,pin:f32,limits:vec2)->Transform {
  rigid(socket)
  rigid(plug)
  require(bore>0.0 && pin>0.0 && limits.x<=limits.y,"invalid pin, bore or clearance interval")
  require(bore-pin>=limits.x && bore-pin<=limits.y,"diametral clearance outside joint limits")
  return space.mate(socket,plug)
}
// Check another datum after solving the first. q and -q are equivalent.
pub fn check(a:Transform,b:Transform,gap:f32,angle:f32) {
  rigid(a)
  rigid(b)
  require(gap>=0.0 && angle>=0.0 && angle<=PI,"invalid joint tolerances")
  require(distance(a.pos,b.pos)<=gap,"secondary datum misses position tolerance")
  let delta=conjugate(a.rot)*b.rot
  require(length(delta.xyz)<=sin(angle*0.5),"secondary datum misses orientation tolerance")
}
// Center a row inside a usable span and reject overlap, including the end margins.
pub fn slot(i:i32,count:i32,span:f32,width:f32,gap:f32)->f32 {
  require(count>0 && i>=0 && i<count,"invalid array count or index")
  require(width>0.0 && gap>=0.0 && f32(count)*width+f32(count-1)*gap<=span,"array does not fit the usable span")
  if count==1 { return 0.0 }
  return (f32(i)/f32(count-1)-0.5)*(span-width)
}
