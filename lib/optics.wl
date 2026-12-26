// Linear RGB. Normal incidence in air. Use the same distance unit for
// thickness and reciprocal absorption. These functions also run in Wasm.
pub fn dielectric(ior:f32)->f32 {
  let n=max(1.0,ior)
  let r=(n-1.0)/(n+1.0)
  return r*r
}
pub fn conductor(eta:vec3,extinction:vec3)->vec3 {
  let n=max(eta,vec3(0.0))
  let a=n-vec3(1.0)
  let b=n+vec3(1.0)
  let k2=extinction*extinction
  return (a*a+k2)/(b*b+k2)
}
// Snell's law for a ray entering a homogeneous slab.
pub fn path(thickness:f32,cosine:f32,ior:f32)->f32 {
  let c=saturate(abs(cosine))
  return max(0.0,thickness)/sqrt(max(0.000001,1.0-(1.0-c*c)/max(1.0,ior*ior)))
}
pub fn transmission(absorption:vec3,distance_:f32)->vec3 {
  let a=max(absorption,vec3(0.0))*(-max(distance_,0.0))
  return vec3(exp(a.x),exp(a.y),exp(a.z))
}
