// u is the signed distance from the lens centre along the unit axis.
pub fn normal(u:f32,axis:vec2)->vec3 {
  let w=u*u+0.36
  // Snell at exit. The internal direction times the index is
  // (-0.6, 0, sqrt(1.5^2 - 0.6^2)). The ray travels four more metres.
  let outgoing=normalize(vec3(axis*(-3.0*w-0.72*u),4.0*w))
  return normalize(vec3(-0.6*axis,1.374772708486752)-outgoing)
}
