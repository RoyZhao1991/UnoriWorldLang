// Both the mirror and the eye start inside two tilted glass cells.
// The view probe extends beyond the eye to classify each placement.
// 1 / 2 toggle outer and inner glass. T moves the emitter into the glass.
// Arrows rotate the inner cell, Space clears the dye, R resets.
use stock from "std/stock"
use form from "std/form"
program "07.03 · Inside glass" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:2,
  rayOriginSolids:2,reflectionLayers:2,rayTriangles:28,curve:"linear"}

input indices:vec2=vec2(1.23,1.51)
input shellDye:vec3=vec3(0.13,0.015,0.044)
input coreDye:vec3=vec3(0.024,0.102,0.059)
state outer:bool=true
state inner:bool=true
state clear:bool=false
state close:bool=false
state angle:f32=0.13
on key "Digit1" down {outer=!outer}
on key "Digit2" down {inner=!inner}
on key "Space" down {clear=!clear}
on key "KeyT" down {close=!close}
on key "ArrowLeft" down {angle=max(-0.2,angle-0.05)}
on key "ArrowRight" down {angle=min(0.2,angle+0.05)}
on key "KeyR" down {outer=true;inner=true;clear=false;close=false;angle=0.13}

mesh Cell {
  crease(45deg)
  form.box(vec3(0.0),vec3(1.0),NO_ROTATION)
}
material Glass medium two_sided {
  surface(f){
    return Medium{normal:f.normal,ior:f.tint.w,boundary:true,rough:0.0,absorption:f.tint.xyz}
  }
}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}
}
material Signal {
  surface(f){
    let x=f.world.x
    let y=f.world.y
    let fan=0.52+0.39*cos(3.8*x+0.75*sin(2.8*y))
    let wave=0.54+0.32*sin(3.2*y-0.58*x)
    let ring=0.61+0.3*cos(0.53*(x*x+y*y))
    return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:vec3(fan,wave,ring)}
  }
}
world {
  place stock.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.0)) radiance vec3(0.0)
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.39479112}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let n=clamp(indices,vec2(1.0),vec2(2.5))
  let dye=if clear {0.0} else {1.0}
  if outer {
    let a=transform(vec3(0.0),yaw(-0.075),vec3(10.0,6.0,7.0))
    draw Cell with Glass at a tint vec4(shellDye*dye,n.x)
  }
  if inner {
    let b=transform(vec3(0.0),yaw(angle),vec3(5.4,4.0,4.0))
    draw Cell with Glass at b tint vec4(coreDye*dye,n.y)
  }
  let z=if close {2.8} else {12.0}
  draw stock.Panel with Signal at transform(vec3(0.0,0.0,z),quat(0.0,1.0,0.0,0.0),vec3(64.0))
}
