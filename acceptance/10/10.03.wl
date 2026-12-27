// Fixed quality until explicitly enabled. Each level samples the same
// continuous signal over the same domain; only the spatial step changes.
use b from "std/budget"
use s from "std/stock"
program "10.03 · Sustained load" {tick_rate:60hz,frame_ms:16.667}
universe {adaptive:false}
observe perf
input enabled:bool=false
input targetMs:f32=16.667
input memoryMiB:f32=512.0
output level:i32=0
output samples:i32=512
output active:bool=false
output timers:vec3=vec3(0.0)
state control:b.Control=b.Control{}
state manual:bool=false
state clock:f32=0.0
const ROWS:[i32;6]=[16,16,12,12,8,8]
const COLS:[i32;6]=[32,24,24,16,16,12]
on key "Space" down{manual=!manual}
on tick(dt){
  clock+=dt
  active=enabled || manual
  if active{
    let policy=b.Policy{targetMs:max(1.0,targetMs),limitMiB:memoryMiB}
    control=b.advance(control,policy,perf,dt)
  }else{control=b.Control{}}
  level=control.level
  timers=vec3(control.hotMs,control.coolMs,control.holdMs)
  samples=ROWS[level]*COLS[level]
}
material Sample display {surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz}}}
on view(_a){
  camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0),fov:0.927295218}
  let ny=ROWS[level]
  let nx=COLS[level]
  let cell=vec2(4.0/f32(nx),2.0/f32(ny))
  for j in 0..ny{
    for i in 0..nx{
      let xy=(vec2(f32(i),f32(j))+vec2(0.5))*cell-vec2(2.0,1.0)
      let v=0.5+0.5*cos(6.0*length(xy)-clock*2.0)
      let tint0=mix(#12345a,#edbf64,v)
      draw s.Panel with Sample at transform(vec3(xy,0.0),NO_ROTATION,vec3(cell,1.0)) tint vec4(tint0,1.0)
    }
  }
}
