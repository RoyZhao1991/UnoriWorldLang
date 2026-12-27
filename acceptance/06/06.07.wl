use r from "std/rigcam"
use s from "std/stock"
program "06.07 · Multi-target framing" {tick_rate:120hz}
const a:r.Ball=r.Ball{center:vec3(-2.0,-0.4,0.0),radius:0.65}
const b:r.Ball=r.Ball{center:vec3(1.8,0.3,-0.4),radius:0.86}
state mixPoint:r.Pin=r.Pin{center:a.center}
state n:i32=0
on tick(_dt){
  n=(n+1)%960
  let u=smoothstep(0.0,1.0,f32(min(n,960-n))/480.0)
  mixPoint=r.combine(r.Pin{center:a.center,weight:1.0-u},r.Pin{center:b.center,weight:u})
}
world {
  place s.Block with s.Lamp at Transform{pos:a.center,scale:vec3(0.35)} tint vec4(#49c5d9,1.0)
  place s.Block with s.Lamp at Transform{pos:b.center,scale:vec3(0.49)} tint vec4(#d9a649,1.0)
}
on view(_a){
  let vb=hud_size()
  let both=r.enclose(a,b)
  let cover=r.Ball{center:mixPoint.center,radius:both.radius+distance(mixPoint.center,both.center)}
  let cam=r.group(cover,NO_ROTATION,58deg,vb.x/vb.y,0.9)
  camera{eye:cam.eye,look:cam.look,up:cam.up,fov:cam.fov,near:cam.near,range:cam.range}
}
