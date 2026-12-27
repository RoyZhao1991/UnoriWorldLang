use r from "std/rigcam"
use s from "std/stock"
program "06.06 · Moving focal plane" {tick_rate:120hz}
state lens:r.Lens=r.Lens{focus:6.0,focal:35.0}
state subject:vec3=vec3(0.7,0.0,-6.0)
state t:f32=0.0
on tick(dt){
  t+=dt
  subject=vec3(0.7,0.0,-6.0+2.0*sin(t))
  lens=r.focus(lens,vec3(0.0),vec3(0.0,0.0,-1.0),subject,35.0+8.0*sin(0.5*t),12.0,dt)
}
on view(_a){
  camera{eye:vec3(0.0),look:vec3(0.0,0.0,-1.0),fov:r.vfov(lens,24.0)}
  grade{focus:lens.focus,blur:0.05}
  sun{dir:vec3(0.4,0.8,0.6)}
  draw s.Block with s.Brushed at Transform{pos:subject,scale:vec3(0.52)} tint vec4(#4cadca,1.0)
  for i in 0..9{
    draw s.Block with s.Brushed at Transform{pos:vec3(-0.5-0.32*f32(i),0.0,-3.0-1.2*f32(i)),scale:vec3(0.14,0.6,0.14)} tint vec4(#dea251,1.0)
  }
}
