// A card behind the observer. Its UV, local position, view direction,
// time-independent uniform and tint are evaluated at each mirror hit.
use s from "std/stock"
program "07.03 · Reflected surface" {tick_rate:60hz}
cinema {reflection:1.0,rayMaterials:true,rayTriangles:32,curve:"linear"}
input gain:f32=1.0
input shift:f32=0.0
input blue:f32=0.7
input hide:bool=false
uniform exposure:f32=1.0
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.05,albedo:vec3(1.0)}}
}
fn gradient(p:vec2,localX:f32,direction:f32)->vec3 {
  return vec3(0.1+0.75*p.x,0.1+0.75*p.y,0.5+localX*0.25+direction*0.35)
}
material Paint {
  surface(f){
    let color=gradient(f.uv,f.local.x,f.view.x)*f.tint.xyz*exposure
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
    draw s.Panel with Paint at transform(vec3(shift,0.0,5.0),quat(0.0,1.0,0.0,0.0),vec3(3.2,1.8,1.0)) tint vec4(1.0,1.0,blue,1.0)
  }
}
