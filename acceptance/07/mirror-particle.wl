// The camera sees two sheets of suspended particles only in the mirror.
// Space reverses the sun. L removes the rear sheet. P switches between
// spot and point light. B inserts an occluder. D unfolds the camera.
use s from "std/stock"
program "07.03 · Suspended light" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,reflectionLayers:2,rayEnvironment:true,rayTriangles:22,curve:"linear"}
input phaseBias:f32=0.35
input copper:f32=0.68
input ice:f32=0.56
input beam:f32=1.0
input daylight:f32=1.0
input fill:f32=0.25
input ripple:bool=true
input radius:f32=5.0
state reverse:bool=false
state rear:bool=true
state spot:bool=true
state blocked:bool=false
state direct:bool=false
on key "Space" down {reverse=!reverse}
on key "KeyL" down {rear=!rear}
on key "KeyP" down {spot=!spot}
on key "KeyB" down {blocked=!blocked}
on key "KeyD" down {direct=!direct}
uniform g:f32=0.0
uniform striped:bool=false

material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04}}
}
fn density(p:vec3)->f32 {
  let h=3.6*p.y+1.4*cos(1.8*p.x+p.z)+0.55*sin(5.3*p.x+0.8*p.y)
  let a=0.5+0.5*cos(h)
  let thread=0.78+0.22*sin(3.8*h+1.3*sin(5.6*p.x-6.2*p.y))
  return 0.04+0.96*a*a*thread
}
material Aerosol blend two_sided {
  surface(f){
    let scale=if striped {density(f.world)} else {1.0}
    return Surface{normal:f.normal,albedo:f.tint.xyz,particle:true,phase:g,
      opacity:f.tint.w*scale,glow:vec3(0.018,0.012,0.022)}
  }
}
sky(_d,lighting){
  return if lighting {vec3(0.125,0.25,0.5)} else {vec3(0.0)}
}
world {
  place s.Panel with s.Lamp at transform(vec3(0.0,0.0,32.0),yaw(180deg),vec3(62.0,35.0,1.0)) tint vec4(0.012,0.025,0.06,1.0)
}
on view(_a){
  g=phaseBias
  striped=ripple
  if direct {
    camera{eye:vec3(0.0,0.0,-1.996),look:vec3(0.0,0.0,5.0),fov:0.927295218}
  }else{
    camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
    draw s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))
  }
  let axis=vec3(1.4,0.0,1.0)
  let direction=if reverse {-axis} else {axis}
  sun{dir:normalize(direction),color:vec3(0.9,1.2,1.6)*daylight,ambient:fill}
  light{at:vec3(2.1,0.0,5.5),color:vec3(18.0,12.0,7.0)*beam,radius:radius,
    axis:-axis,cone:if spot {14deg} else {0.0}}
  grade{bloom:0.0,vignette:0.0}
  let size=vec3(16.0,8.5,1.0)
  draw s.Panel with Aerosol at transform(vec3(0.0,0.0,4.0),NO_ROTATION,size) tint vec4(0.95,0.48,0.26,copper)
  if rear {
    draw s.Panel with Aerosol at transform(vec3(0.0,0.0,5.0),yaw(180deg),size) tint vec4(0.23,0.68,0.95,ice)
  }
  if blocked {
    draw s.Block with s.Lamp at transform(vec3(0.7,0.0,4.5),NO_ROTATION,vec3(0.175)) tint vec4(0.0)
  }
}
