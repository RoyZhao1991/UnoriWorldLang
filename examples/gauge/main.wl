use s from "std/stock"
use dial from "dial.wl"
program "潮位仪  /  TIDAL HEIGHT" {aspect:1.7777778, transparent:true}
input speed:f32=1.0
output height:f32=1.6
state elapsed:f32=0.0
state paused:bool=false
on key "Space" down {paused=!paused}
on tick(dt) {
  if !paused {elapsed+=dt*speed}
  height=dial.height(floor(elapsed*12.0)/12.0)
}
texture Face[480,270] { dial.face(floor(elapsed*12.0)/12.0) }
material Gauge display blend {
  surface(f){
    let t=sample2d(Face,f.uv)
    return Surface{albedo:t.xyz,normal:f.normal,opacity:t.w}
  }
}
world {place s.Panel with Gauge at Transform{scale:vec3(1.6,0.9,1.0)}}
on view(_a){camera{eye:vec3(0.0,0.0,0.5),look:vec3(0.0),fov:90deg}}
