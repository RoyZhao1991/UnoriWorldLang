// Measured materials for the example worlds. The caller chooses scale,
// projection, tint and wear. See maps/SOURCES.md for the asset licences.
use finish from "std/finish"
texture Grain from "maps/grain-base.png" normal_dx "maps/grain-normal.png" orm "maps/grain-orm.png"
texture Oxide from "maps/oxide-base.png" normal_dx "maps/oxide-normal.png" orm "maps/oxide-orm.png"
texture Aggregate from "maps/asphalt-base.png" normal_dx "maps/asphalt-normal.png" orm "maps/asphalt-orm.png"

pub fn wood(f:Fragment,uv:vec2,pigment:vec3)->Surface{
  let raw=sample_pbr(Grain,f,uv,0.86)
  var s=finish.pigmented(raw,f.normal,pigment,vec3(0.15,0.129,0.10),0.85,1.0)
  s.rough=mix(0.23,0.86,raw.rough)
  s.clearcoat=0.26
  s.coat_normal=f.normal
  s.coat_rough=0.31
  return s
}
pub fn patina(f:Fragment,uv:vec2,paint:vec3,exposure:f32)->Surface{
  let raw=sample_pbr(Oxide,f,uv,0.89)
  let stain=saturate((raw.albedo.x-raw.albedo.z)*11.0)
  let age=smoothstep(0.18,0.94,stain+0.35*raw.rough)
  let wear=saturate(exposure*age)
  var s=raw
  s.rough=mix(0.23+0.19*raw.rough,raw.rough,wear)
  s.metal=mix(0.57,raw.metal,wear)
  s.albedo=mix(paint*(0.68+0.63*raw.metal+0.32*raw.ao),raw.albedo,wear)
  return s
}
pub fn mineral(f:Fragment,uv:vec2,strength:f32)->Surface{
  return sample_pbr(Aggregate,f,uv,strength)
}
