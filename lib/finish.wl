// Scale-aware material helpers, shared between CPU and shader expressions.
use noise from "std/noise"
pub fn falloff(distance_:f32,range_:f32)->f32 {
  return 1.0-smoothstep(range_*0.37,range_,distance_)
}
pub fn grain(p:vec2,dist:f32)->f32 {
  return (noise.value2(p*55.0)-0.5)*falloff(dist,15.0)
}
pub fn wet(p:vec2,dist:f32,t:f32)->vec3 {
  let streak=noise.value2(p*vec2(17.0,3.7)+vec2(0.0,t*0.36))-0.5
  let ripple=noise.value2(p*vec2(6.0,51.0)-vec2(t*0.38,0.0))-0.5
  let k=falloff(dist,33.0)
  return normalize(vec3(streak*0.079*k,1.0,(ripple*0.41+streak*0.18)*k))
}
// A shallow surface mounted in local XY. Keep a small border in UV space.
pub fn panelTint(uv:vec2,center:vec3,border:vec3,width:f32)->vec3 {
  let edge=max(abs(uv.x),abs(uv.y))
  return mix(center,border,smoothstep(1.0-width-0.012,1.0-width,edge))
}
