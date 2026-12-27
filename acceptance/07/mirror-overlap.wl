// The two closed cells intersect behind the eye. The last one entered
// owns the overlap. Left/right move B through four different arrangements.
// 1 and 2 toggle the cells, Space clears both dyes. R resets the experiment.
use s from "std/stock"
use form from "std/form"
program "07.03 · Intersecting glass" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,reflectionBounces:1,reflectionLayers:4,rayMediumDepth:2,
  rayOverlap:true,rayMedia:true,rayMaterials:true,rayTriangles:28,curve:"linear"}

input indices:vec2=vec2(1.48,1.71)
input dyeA:vec3=vec3(0.27,0.041,0.02)
input dyeB:vec3=vec3(0.009,0.21,0.17)
state phase:i32=0
state first:bool=true
state second:bool=true
state clear:bool=false
on key "ArrowRight" down {phase=(phase+1)%4}
on key "ArrowLeft" down {phase=(phase+3)%4}
on key "Digit1" down {first=!first}
on key "Digit2" down {second=!second}
on key "Space" down {clear=!clear}
on key "KeyR" down {phase=0;first=true;second=true;clear=false}

mesh Cell {
  crease(45deg)
  form.box(vec3(0.0),vec3(1.0),NO_ROTATION)
}
material Glass medium two_sided {
  surface(f){
    return Medium{normal:f.normal,boundary:true,rough:0.0,ior:f.tint.w,absorption:f.tint.xyz}
  }
}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}
}
material Chart {
  surface(f){
    let uv=f.uv-vec2(0.5)
    let ring=0.53+0.37*cos(TAU*(24.0*dot(uv,uv)+1.6*uv.y))
    let lines=0.59+0.34*sin(TAU*(8.0*uv.x+2.0*uv.y))
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(lines,ring,0.5+0.9*uv.x)}
  }
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(2.0,1.2,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.489957326}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let dye=if clear {0.0} else {1.0}
  let n=clamp(indices,vec2(1.0),vec2(2.5))
  if first{
    let a=transform(vec3(0.0,0.0,9.0),yaw(0.08),vec3(6.5,4.2,3.0))
    draw Cell with Glass at a tint vec4(dyeA*dye,n.x)
  }
  if second{
    let z=if phase==0 {11.7} else if phase==1 {9.0} else if phase==2 {16.25} else {6.0}
    // At phase 1 all corners must fit, including under relative yaw.
    let half=if phase==1 {vec3(5.1,3.2,1.3)} else {vec3(8.8,5.6,2.2)}
    let b=transform(vec3(0.0,0.0,z),yaw(-0.11),half)
    draw Cell with Glass at b tint vec4(dyeB*dye,n.y)
  }
  let back=quat(0.0,1.0,0.0,0.0)
  draw s.Panel with Chart at transform(vec3(0.0,0.0,20.0),back,vec3(32.0,18.0,1.0))
}
