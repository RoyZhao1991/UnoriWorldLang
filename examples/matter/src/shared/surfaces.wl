// Measured materials for the example worlds. The caller chooses scale,
// projection, tint and wear. See maps/SOURCES.md for the asset licences.
use mat from "std/matter"
use finish from "std/finish"
use matter from "../matter/surface.wl"
texture Oxide from "../../../shared/maps/oxide-base.png" normal_dx "../../../shared/maps/oxide-normal.png" orm "../../../shared/maps/oxide-orm.png"
texture Aggregate from "../../../shared/maps/asphalt-base.png" normal_dx "../../../shared/maps/asphalt-normal.png" orm "../../../shared/maps/asphalt-orm.png"

pub fn wood(f:Fragment,uv:vec2,pigment:vec3)->Surface{
  let raw=matter.raw(f,uv,0.86)
  var s=finish.pigmented(raw,f.normal,pigment,vec3(0.15,0.129,0.10),0.85,1.0)
  s.rough=mix(0.23,0.86,raw.rough)
  s.clearcoat=0.26
  s.coat_normal=f.normal
  s.coat_rough=0.31
  return s
}
pub fn patina(f:Fragment,uv:vec2,paint:vec3,exposure:f32,legacy:bool)->Surface{
  let raw=sample_pbr(Oxide,f,uv,0.89)
  let stain=saturate((raw.albedo.x-raw.albedo.z)*11.0)
  let age=smoothstep(0.18,0.94,stain+0.35*raw.rough)
  let wear=saturate(exposure*age)
  var s=raw
  s.rough=mix(0.23+0.19*raw.rough,raw.rough,wear)
  s.metal=mix(0.57,raw.metal,wear)
  s.albedo=mix(paint*(0.68+0.63*raw.metal+0.32*raw.ao),raw.albedo,wear)
  if !legacy{
    let crust=smoothstep(0.085,0.72,wear)
    s.metal=mix(0.91,0.64,wear)
    s=mat.powder(s,crust,raw.rough)
  }
  return s
}
pub fn mineral(f:Fragment,uv:vec2,strength:f32)->Surface{
  return sample_pbr(Aggregate,f,uv,strength)
}
