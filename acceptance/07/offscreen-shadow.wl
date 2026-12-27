// At 16:9 the emitter and the occluder sit outside the right edge.
// Only the receiver intersects the camera, yet shadow rays meet the box.
use s from "std/stock"
program "07.06 · 画外动态投影" {tick_rate:60hz}
cinema {lights:"lamps",lightCount:"used",contact:1.0,rayTriangles:12}
state lamps:[vec4;2]=[vec4(0.0);2]
state used:i32=1
input move:bool=true
input enabled:bool=true
input height:f32=0.0
input sourceY:f32=0.0
input reach:f32=5.0
state phase:f32=0.0
fn placeLight(){
  lamps[0]=vec4(3.0,sourceY,1.4,reach)
  lamps[1]=vec4(24.0,13.0,6.0,0.0)
}
on start{placeLight()}
on tick(dt){
  if move{phase+=dt*2.0}
  placeLight()
}
material Receiver {surface(f){return Surface{normal:f.normal,albedo:vec3(0.8),rough:0.9}}}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  draw s.Panel with Receiver at transform(vec3(0.0),NO_ROTATION,vec3(2.9,1.8,1.0))
  if enabled{
    let pos=vec3(1.65,height+0.45*sin(phase),0.77)
    draw s.Block with s.Lamp at transform(pos,NO_ROTATION,vec3(0.055,0.14,0.08)) tint vec4(0.0) radiance vec3(0.0)
  }
}
