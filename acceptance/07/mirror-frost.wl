// Both objects are behind the eye. Compare the projected fine lines at
// two distances. 1 and 2 switch the ground finish on each face, arrows
// change its width, Space moves the chart, R resets the keyboard state.
use s from "std/stock"
use form from "std/form"
program "07.03 · Ground glass" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
  rayRoughSamples:16,reflectionLayers:2,reflectionBounces:1,rayTriangles:16,curve:"linear"}

input width:f32=0.32
input index:f32=1.5
input loss:vec3=vec3(0.12,0.05,0.01)
input gap:f32=7.0
input front:bool=true
input back:bool=false
state flipFront:bool=false
state flipBack:bool=false
state closeUp:bool=false
state bias:f32=0.0
uniform finish:vec2=vec2(0.32,0.0)

on key "Digit1" down {flipFront=!flipFront}
on key "Digit2" down {flipBack=!flipBack}
on key "Space" down {closeUp=!closeUp}
on key "ArrowLeft" down {bias-=0.04}
on key "ArrowRight" down {bias+=0.04}
on key "KeyR" down {flipFront=false;flipBack=false;bias=0.0;closeUp=false}

mesh Plate {crease(35deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}
}
material Ground medium two_sided {
  surface(f){
    let r=if f.local.z<0.0 {finish.x} else {finish.y}
    return Medium{normal:f.normal,boundary:true,rough:r,ior:f.tint.w,absorption:f.tint.xyz}
  }
}
material Lines {
  surface(f){
    let p=f.world.xy
    let red=0.45+0.32*sin(3.0*p.x+1.6*p.y)
    let green=0.43+0.28*cos(4.7*p.y-0.9*p.x)
    let blue=0.49+0.33*cos(11.0*p.x+2.6*p.y)
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(red,green,blue)}
  }
}

sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at Transform{} radiance vec3(0.0)
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.199337305}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let r=clamp(width+bias,0.0,1.0)
  finish=vec2(if front!=flipFront {r} else {0.0},if back!=flipBack {r} else {0.0})
  let dist=if closeUp {0.25} else {clamp(gap,0.25,12.0)}
  draw Plate with Ground at transform(vec3(0.0,0.0,9.0),NO_ROTATION,vec3(6.0,6.0,1.0)) tint vec4(loss,clamp(index,1.0,2.5))
  draw s.Panel with Lines at transform(vec3(0.0,0.0,10.0+dist),yaw(180deg),vec3(100.0))
}
