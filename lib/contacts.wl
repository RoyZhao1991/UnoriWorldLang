// Equal-mass sphere contacts. Add velocityDelta to the first body's previous
// velocity. Both sides must see the same time slice and distinct, stable IDs.
pub fn velocityDelta(i:i32, j:i32, separation:vec3, relativeVelocity:vec3,
                     distance:f32, stiffness:f32, restitution:f32, dt:f32)->vec3{
  let d2=dot(separation,separation)
  if i==j || distance<=0.0 || d2>=distance*distance {return vec3(0.0)}
  let d=sqrt(d2)
  let fallback=if i>j {1.0} else {-1.0}
  let axis=if d>1.0e-10 {separation/max(d,1.0e-10)} else {vec3(fallback,0.0,0.0)}
  let approach=min(0.0,dot(relativeVelocity,axis))
  return axis*(max(0.0,stiffness)*(distance-d)*max(0.0,dt)
               -0.5*(1.0+saturate(restitution))*approach)
}
