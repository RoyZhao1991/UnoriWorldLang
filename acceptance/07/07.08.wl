// One fixed 16-period / m target. Red and green are axial coverages,
// blue is their union. Move the eye by a fraction of one period.
use s from "std/stock"
use sh from "std/shading"
program "07.08 · 连续材质投影" {tick_rate:60hz}
input metres:f32=2.0
input shift:vec2=vec2(0.0)
input filtered:bool=true
input probe:vec2=vec2(0.0)
input pixels:i32=128
output coverage:vec3=vec3(0.0)
uniform useFilter:bool=true
fn evaluate(uv:vec2,foot:sh.Footprint)->vec3{
  let w=sh.span(foot)
  return vec3(sh.stripe(uv.x,0.22,w.x),sh.stripe(uv.y,0.37,w.y),sh.grid(uv,vec2(0.22,0.37),foot))
}
on tick(_dt){
  let width=if filtered{16.0*metres/f32(max(1,pixels))}else{0.0}
  coverage=evaluate(probe,sh.Footprint{dx:vec2(width,0.0),dy:vec2(0.0,width)})
}
material Detail display {
  surface(f){
    let scale=if useFilter{16.0}else{0.0}
    let foot=sh.project(f,vec3(scale,0.0,0.0),vec3(0.0,scale,0.0))
    return Surface{normal:f.normal,albedo:evaluate(f.world.xy*16.0,foot)}
  }
}
world{place s.Panel with Detail at transform(vec3(0.0),NO_ROTATION,vec3(160.0))}
on view(_a){
  useFilter=filtered
  let center=vec3(shift/16.0,0.0)
  camera{eye:center+vec3(0.0,0.0,metres),look:center,fov:0.927295218,near:0.01}
}
