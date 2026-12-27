// The source is behind the lower receiver plane. Its cosine is zero
// there. Only the offset, right-facing relay can illuminate that card.
use s from "std/stock"
program "07.02 · 双次间接反射" {tick_rate:60hz}
cinema {gi:1.0}
input gain:f32=2.0
input relay:bool=true
input shift:f32=0.0
material White {surface(f){return Surface{normal:f.normal,albedo:vec3(0.95),rough:1.0}}}
material Relay {surface(_f){return Surface{normal:vec3(1.0,0.0,0.0),albedo:vec3(0.95),rough:1.0}}}
sky(_d){return vec3(0.0)}
world{place s.Panel with White at transform(vec3(0.4,-0.4,0.16),NO_ROTATION,vec3(0.8))}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  if relay{draw s.Panel with Relay at transform(vec3(-0.2,0.0,0.24),NO_ROTATION,vec3(0.4,1.6,1.0))}
  draw s.Panel with s.Lamp at transform(vec3(0.4+shift,0.4,0.12),NO_ROTATION,vec3(0.8)) tint vec4(gain,0.07*gain,0.0,1.0)
}
