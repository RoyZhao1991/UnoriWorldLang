// The camera sees only the front mirror. A tilted glass sheet at Z=9
// refracts the signal at Z=14. Space pauses, T fills the path to the
// signal, G removes the glass altogether, R restores the initial pose.
use s from "std/stock"
program "07.03 · Glass behind the eye" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,rayTriangles:6,curve:"linear"}

input animate:bool=true
input tilt:f32=0.29
input slide:f32=0.0
input ior:f32=1.5
input thickness:f32=0.95
input absorption:vec3=vec3(0.52,0.18,0.035)
input gain:f32=1.0
input bypass:bool=false
// Tilt, horizontal displacement of the signal and current glass thickness.
output pose:vec3=vec3(0.29,0.0,0.95)
state clock:f32=0.0
state running:bool=true
state full:bool=false
state remove:bool=false
uniform indexOfGlass:f32=1.5

on key "Space" down {running=!running}
on key "KeyT" down {full=!full}
on key "KeyG" down {remove=!remove}
on key "KeyR" down {clock=0.0;full=false;remove=false}
on tick(dt){
  if animate && running{clock+=dt}
  let t=if animate {clock} else {0.0}
  pose=vec3(tilt+0.15*sin(0.8*t),slide+0.9*sin(1.5*t),if full {0.0} else {thickness})
}

material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04}}
}
material Glass medium {
  surface(f){return Medium{normal:f.normal,ior:indexOfGlass,rough:0.0,thickness:f.tint.w,absorption:f.tint.xyz}}
}
material Chart {
  surface(f){
    let band=0.5+0.31*cos(TAU*(3.0*f.uv.x+f.uv.y))
    let color=vec3(0.08+0.8*f.uv.x,0.04+0.92*f.uv.y,band)
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:color*f.tint.xyz}
  }
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  indexOfGlass=ior
  let back=quat(0.0,1.0,0.0,0.0)
  draw s.Panel with Chart at transform(vec3(pose.y,0.0,14.0),back,vec3(17.0,10.0,1.0)) tint vec4(vec3(gain),1.0)
  if !(bypass||remove){
    draw s.Panel with Glass at transform(vec3(0.0,0.0,9.0),yaw(pose.x)*back,vec3(10.0,6.0,1.0)) tint vec4(absorption,pose.z)
  }
}
