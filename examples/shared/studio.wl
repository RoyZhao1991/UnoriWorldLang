// Analytic, asymmetric studio lights. Only evaluated when baking the
// reflection environment. The direct view sees a continuous dark cyclorama.
fn box(q:vec2,h:vec2,feather:f32)->f32 {
  return 1.0-smoothstep(0.0,feather,max(abs(q.x)-h.x,abs(q.y)-h.y))
}
pub fn backdrop(d:vec3,lighting:bool)->vec3 {
  if !lighting {return mix(#0f1117,#273647,smoothstep(0.0,0.79,-d.y))}
  let loft=smoothstep(-0.28,0.81,d.y)
  let fill=vec3(0.21,0.242,0.31)*(0.086+1.9*loft)
  let panel=box(d.xz-vec2(-0.16,0.16),vec2(0.52,0.47),0.24)*smoothstep(0.03,0.64,d.y)
  let strip=box(d.yz-vec2(0.19,0.01),vec2(0.041,0.68),0.074)*abs(d.x)
  let rim=box(d.xy-vec2(0.01,0.47),vec2(0.46,0.094),0.24)*smoothstep(0.14,0.51,-d.z)
  let window=box(d.xy-vec2(-0.56,0.24),vec2(0.11,0.35),0.069)*smoothstep(0.18,0.45,d.z)
  let floor=vec3(0.21,0.24,0.29)*(1.0-smoothstep(-0.59,-0.18,d.y))
  return fill+floor+vec3(1.0,0.97,0.94)*panel*2.62+vec3(0.84,0.88,1.0)*strip*6.4+vec3(1.0)*rim*3.4+vec3(0.82,0.91,1.0)*window*3.7
}
