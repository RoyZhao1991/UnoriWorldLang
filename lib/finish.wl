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
  let brush=vec3(0.0,1.0,0.28)
  let scratch=brush-n*dot(n,brush)
  return Surface{albedo:base*(0.85+0.19*stain+0.22*line),metal:0.84-0.37*oxide,rough:0.193+0.22*oxide+0.163*line,normal:normalize(n+scratch*(line*0.081))}
}
// Parallel plane behind a pane. Supply a signed tangent-space view vector,
// in-plane units per meter and physical depth. Bound grazing parallax.
pub fn recess(uv:vec2,eye:vec3,density:vec2,depth:f32)->vec2 {
  return uv-eye.xy*density*(depth/max(0.22,abs(eye.z)))
}

// Soft analytic footprint on the receiving plane. p and radii must be
// in the same local units. One radius reaches the foot's contact edge.
pub fn footprint(p:vec2,radii:vec2)->f32 {
  let x=length(p/max(abs(radii),vec2(0.00001)))
  let rim=1.0-smoothstep(0.89,1.32,x)
  let skirt=1.0-smoothstep(0.97,2.7,x)
  return 1.0-0.58*rim-0.29*skirt
}
// Normal of a thin water film on XZ. A ring fades out before it crosses
// the edge of its cell. Distant highlights use the low frequency flow.
pub fn waterFilm(p:vec2,dist:f32,t:f32,wetness:f32)->vec3 {
  let wet_=saturate(wetness)
  let flow=wet(p,dist,t)
  var slope=flow.xz*(0.52-0.39*wet_)
  if dist<13.0 && wet_>0.05 {
    let q=p*1.34
    let ix=i32(floor(q.x))
    let iz=i32(floor(q.y))
    let k=noise.hash2(ix,iz)
    let a=fract(t*(0.91+0.44*k)+k*8.0)
    let d=fract(q)-(vec2(k,noise.hash2(iz+42,ix))*0.29+vec2(0.35))
    let r=length(d)
    let w=(r-0.305*a)*22.0
    let mask=1.0-smoothstep(0.258,0.344,r)
    slope+=d*(0.028*mask*wet_*falloff(dist,13.0)*a*(1.0-a)*sin(w*3.1)/((0.024+r)*(0.28+w*w)))
  }
  return normalize(vec3(slope.x,1.0,slope.y))
}
