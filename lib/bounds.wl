// Broad phase for a whole moving group. The caller supplies a ball
// enclosing the entire sweep, including the size of each object.
// Finite local coordinates, distance units consistent with radius.
// A false result means "test the geometry", including near tangency.
pub fn missesBall(origin:vec3,direction:vec3,limit:f32,center:vec3,radius:f32)->bool{
  let offset=origin-center
  let norm2=dot(direction,direction)
  if norm2<1.0e-20 || norm2>1.0e20 || limit<0.0 || radius<0.0{return false}
  let t=clamp(-dot(offset,direction)/norm2,0.0,limit)
  let gap=offset+t*direction
  let r2=radius*radius
  let padding=0.000003814697265625*(dot(offset,offset)+r2)
  return dot(gap,gap)>r2+padding
}
