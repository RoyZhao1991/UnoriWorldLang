use geo from "std/spatial"
use sweep from "std/sweep"
use stock from "std/stock"

program "连续相交  ·  移动检测门" {tick_rate:60hz}

// The same step is either a solid barrier or a pass-through sensor.
// A stop here pauses the whole planned step, including the moving gate.
input travel:f32=9.0
input gateTravel:f32= -1.0
input gateLift:f32=0.0
input solid:bool=true
output status:i32=0
output crossing:bool=false
output beginAt:vec2=vec2(0.0)
output endAt:vec2=vec2(0.0)
output fraction:f32=0.0
output axes:vec3=vec3(0.0)
state age=0.0
state flip=false
fn toggle(){flip=!flip;age=0.0}
on key "Space" down{toggle()}
on pointer down(_p,_b){toggle()}
fn cart()->geo.Box{return geo.Box{lo:vec3(-4.0,0.0,-0.55),hi:vec3(-3.0,0.75,0.55)}}
fn gate()->geo.Box{
  return geo.Box{lo:vec3(1.0,gateLift,-1.2),hi:vec3(1.015625,gateLift+1.8,1.2)}
}
fn move(x:f32)->vec3{return vec3(x,0.0,0.0)}
on tick(dt){
  age+=dt
  if age>5.0{age=0.0}
  let r=sweep.boxes(cart(),move(travel),gate(),move(gateTravel))
  status=r.status
  crossing=r.status==sweep.OK&&r.hit
  beginAt=r.enter
  endAt=r.leave
  axes=r.entryAxes
  fraction=min(1.0,age/4.0)
  if status!=sweep.OK{fraction=0.0}
  else if crossing&&(solid!=flip){fraction=min(fraction,beginAt.x)}
}

part slab(b:geo.Box,delta:f32,col:vec3){
  mount stock.Plate((b.lo+b.hi)*0.5+move(delta),(b.hi-b.lo)*0.5,col)
}
on view(_alpha){
  camera{eye:vec3(4.0,4.8,11.0),look:vec3(0.4,0.58,0.0),fov:36deg}
  sun{dir:normalize(vec3(0.4,0.73,0.61)),color:vec3(1.5),ambient:0.56}
  mount slab(cart(),fraction*travel,#43d5b1)
  mount slab(gate(),fraction*gateTravel,#ffaa42)
  mount stock.Plate(vec3(0.5,-0.12,0.0),vec3(5.8,0.12,1.32),#293952)
  let x=hud_size().x*0.5
  if status!=sweep.OK{text(vec2(x,70.0),24.0,vec4(1.0),CENTER,"无法判定，已暂停  ·  状态 {status}")}
  else if solid!=flip{text(vec2(x,70.0),24.0,vec4(1.0),CENTER,"接触时暂停  ·  点击切换为检测门")}
  else{text(vec2(x,70.0),24.0,vec4(1.0),CENTER,"记录后穿过  ·  点击切换为挡板")}
  if crossing{text(vec2(x,630.0),19.0,vec4(1.0),CENTER,"预计接触区间  {beginAt.x:.4} 至 {endAt.y:.4}")}
}
