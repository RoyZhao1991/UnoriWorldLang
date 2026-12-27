use r from "std/rigcam"
use s from "std/stock"
program "06.03 · Screen constraint" {tick_rate:120hz}
state t:f32=0.0
state uv:vec2=vec2(0.5,0.35)
state coverage:f32=0.3
on tick(dt){
  t+=dt
  uv=vec2(0.5+0.15*sin(t),0.35+0.04*sin(2.0*t))
  coverage=0.3+0.08*sin(t)
}
material Guide display {surface(f){return Surface{normal:f.normal,albedo:#ff7800}}}
world {place s.Panel with Guide at Transform{scale:vec3(0.5,1.0,1.0)}}
on view(_a){
  let dimensions=hud_size()
  let c=r.frame(vec3(0.0),NO_ROTATION,58deg,dimensions.x/dimensions.y,uv,1.0,coverage)
  camera{eye:c.eye,look:c.look,up:c.up,fov:c.fov,near:c.near,range:c.range}
}
