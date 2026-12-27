// This texture is visible only via its reflection. Toggle swap to repaint it.
use s from "std/stock"
program "07.03 · Reflected dynamic texture" {tick_rate:60hz}
cinema {reflection:1.0,rayMaterials:true,rayTriangles:32,curve:"linear"}
input gain:f32=1.0
input shift:f32=0.0
input swap:bool=false
input hide:bool=false
uniform exposure:f32=1.0
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.05,albedo:vec3(1.0)}}
}
texture Chart[64,32] nearest {
  let red=vec4(1.0,0.0,0.0,1.0)
  let blue=vec4(0.0,0.0,1.0,1.0)
  rect(vec2(0.0),vec2(64.0,32.0),if swap {blue} else {red},0.0)
  rect(vec2(32.0,0.0),vec2(32.0,32.0),if swap {red} else {blue},0.0)
  rect(vec2(0.0),vec2(32.0,16.0),vec4(0.0,1.0,0.0,1.0),0.0)
}
fn chartColor(uv:vec2)->vec3 {return sample2d(Chart,uv).xyz}
material Paint {
  surface(f){
    let color=chartColor(f.uv)*f.tint.xyz*exposure
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:color,unlit:true}
  }
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.0,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  exposure=gain
  if !hide{
    draw s.Panel with Paint at transform(vec3(shift,0.0,5.0),quat(0.0,1.0,0.0,0.0),vec3(3.2,1.8,1.0)) tint vec4(1.0,1.0,0.72,1.0)
  }
}
