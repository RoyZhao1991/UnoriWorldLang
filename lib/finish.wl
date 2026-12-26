// Scale-aware material helpers, shared between CPU and shader expressions.
use noise from "std/noise"
pub fn falloff(distance_:f32,range_:f32)->f32 {
  return 1.0-smoothstep(range_*0.37,range_,distance_)
}
pub fn grain(p:vec2,dist:f32)->f32 {
  if dist>=15.0 { return 0.0 }
  return (noise.value2(p*55.0)-0.5)*falloff(dist,15.0)
}
pub fn wet(p:vec2,dist:f32,t:f32)->vec3 {
  if dist>=33.0 { return vec3(0.0,1.0,0.0) }
  let streak=noise.value2(p*vec2(17.0,3.7)+vec2(0.0,t*0.36))-0.5
  let ripple=noise.value2(p*vec2(6.0,51.0)-vec2(t*0.38,0.0))-0.5
  let k=falloff(dist,33.0)
  return normalize(vec3(streak*0.051*k,1.0,(ripple*0.29+streak*0.09)*k))
}
// A shallow surface mounted in local XY. Keep a small border in UV space.
pub fn panelTint(uv:vec2,center:vec3,border:vec3,width:f32)->vec3 {
  let edge=max(abs(uv.x),abs(uv.y))
  return mix(center,border,smoothstep(1.0-width-0.012,1.0-width,edge))
}

// Seam mask on a repeating rectangular panel. A world-space feather and
// distance fade keep small joints from flashing in the distance.
pub fn seam(uv:vec2,halfWidth:f32,feather:f32)->f32 {
  let d=abs(fract(uv)-vec2(0.5))
  return 1.0-smoothstep(halfWidth,halfWidth+max(0.00001,feather),0.5-max(d.x,d.y))
}
// Grain runs along local X. Broad oxidation survives after tool marks fade.
pub fn brushed(uv:vec2,dist:f32,base:vec3,n:vec3)->Surface {
  let stain=noise.value2(uv*vec2(2.4,3.0))
  let fade=falloff(dist,9.0)
  var line=0.0
  if fade>0.0 { line=(noise.value2(uv*vec2(4.0,123.0))-0.5)*fade }
  let oxide=smoothstep(0.55,0.93,stain)
  return Surface{albedo:base*(0.82+0.23*stain+0.27*line),metal:0.81-0.27*oxide,rough:0.235+0.18*oxide+0.115*line,normal:n}
}
// Parallel plane behind a pane. Supply a signed tangent-space view vector,
// in-plane units per meter and physical depth. Bound grazing parallax.
pub fn recess(uv:vec2,eye:vec3,density:vec2,depth:f32)->vec2 {
  return uv-eye.xy*density*(depth/max(0.22,abs(eye.z)))
}
