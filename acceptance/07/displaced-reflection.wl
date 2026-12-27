// The mesh never changes placement. Its vertices pass the camera's left
// and right limits of the original card as the two uniforms change.
use s from "std/stock"
program "07.03 · Displaced mesh in a mirror" {tick_rate:60hz}
cinema {reflection:1.0,rayMaterials:true,rayTriangles:32,curve:"linear"}
input offset:f32=0.0
input shear:f32=0.0
input gain:f32=1.0
uniform move:f32=0.0
uniform tilt:f32=0.0
uniform exposure:f32=1.0
mesh Card {
  displaced(3.0,3.0)
  let n=vec3(0.0,0.0,1.0)
  let a=vert_full(vec3(-0.5,-0.5,0.0),n,vec2(0.0,1.0))
  let b=vert_full(vec3( 0.5,-0.5,0.0),n,vec2(1.0,1.0))
  let c=vert_full(vec3( 0.5, 0.5,0.0),n,vec2(1.0,0.0))
  let d=vert_full(vec3(-0.5, 0.5,0.0),n,vec2(0.0))
  quad(a,b,c,d)
}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.05,albedo:vec3(1.0)}}
}
fn slide(p:vec3)->f32 {return move+p.y*tilt}
material Ink {
  displace(v){return vec3(slide(v.local),0.0,0.0)}
  varying(v){return vec4(v.uv,0.5+0.2*v.world.x,1.0)}
  surface(f){
    let color=f.attr.xyz*exposure
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:color,unlit:true}
  }
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.0,1.0))
  place Card with Ink at transform(vec3(-1.25,0.0,6.3),quat(0.0,1.0,0.0,0.0),vec3(0.76,1.36,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,0.7),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  move=clamp(offset,0.0,2.5)
  tilt=clamp(shear,-0.8,0.8)
  exposure=gain
}
