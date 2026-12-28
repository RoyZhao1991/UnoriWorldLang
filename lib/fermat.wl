// Exact optical path. The compiler derives momentum and its tangent.
// Signed transverse momentum uses the link's from-minus-to convention.
/// A homogeneous positive-index segment with strictly positive normal thickness.
pub fn medium(index:f32,depth:f32)->bool{
  return index>0.0 && depth>0.0
}
fn opticalLength(distanceSquared:f32,index:f32,depth:f32)->f32{
  return index*sqrt(depth*depth+distanceSquared)
}
/// A straight segment between parallel planes, with unrestricted transverse slope.
@potential @parameters(medium)
pub fn path(delta:f32,index:f32,depth:f32)->f32{
  return opticalLength(delta*delta,index,depth)
}
/// A ray with two free transverse coordinates. Both share the same segment length.
@potential @parameters(medium)
pub fn path2(delta:vec2,index:f32,depth:f32)->f32{
  return opticalLength(dot(delta,delta),index,depth)
}
