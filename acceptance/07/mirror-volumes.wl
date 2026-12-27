// Both boxes are behind the eye. Each has six outward-facing sides.
// 1 and 2 hide the outer and inner box. Space clears the dyes. R resets.
use s from "std/stock"
use form from "std/form"
program "07.03 · Nested glass" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,reflectionBounces:1,reflectionLayers:4,rayMediumDepth:2,
  rayMedia:true,rayMaterials:true,rayTriangles:28,curve:"linear"}

input indices:vec2=vec2(1.48,1.91)
input thickness:vec2=vec2(6.0,2.0)
input outerDye:vec3=vec3(0.16,0.024,0.045)
input innerDye:vec3=vec3(0.025,0.12,0.29)
input outer:bool=true
input inner:bool=true
state hideOuter:bool=false
state hideInner:bool=false
state clear:bool=false
on key "Digit1" down {hideOuter=!hideOuter}
on key "Digit2" down {hideInner=!hideInner}
on key "Space" down {clear=!clear}
on key "KeyR" down {hideOuter=false;hideInner=false;clear=false}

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
    let u=f.uv.x
    let v=f.uv.y
    let bands=0.5+0.36*cos(TAU*(4.0*u+1.5*v))
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.06+0.88*u,0.08+0.84*v,bands)}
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
  let center=vec3(0.0,0.0,10.0)
  // Full depths in local Z. Even the thickest inner box fits inside
  // the thinnest outer one at their relative yaw of 0.32 radians.
  let half=0.5*clamp(thickness,vec2(5.0,0.1),vec2(7.0,3.0))
  let n=clamp(indices,vec2(1.0),vec2(2.5))
  let dye=if clear {0.0} else {1.0}
  if outer && !hideOuter{
    let shell=transform(center,yaw(0.17),vec3(5.2,3.3,half.x))
    draw Cell with Glass at shell tint vec4(outerDye*dye,n.x)
  }
  if inner && !hideInner{
    let core=transform(center,yaw(-0.15),vec3(3.15,2.2,half.y))
    draw Cell with Glass at core tint vec4(innerDye*dye,n.y)
  }
  let back=quat(0.0,1.0,0.0,0.0)
  draw s.Panel with Chart at transform(vec3(0.0,0.0,17.0),back,vec3(18.0,10.0,1.0))
}
