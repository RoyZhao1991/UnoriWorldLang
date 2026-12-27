// The mirror sees two beam splitters behind the eye. Red is transmitted,
// green is reflected then transmitted, blue is reflected twice.
// 1/2/3 toggle the targets. Q/A, W/S, E/D move them on separate rails.
// J/K and N/M adjust the two indices. Space selects equal white sources.
// R clears the keyboard overrides. The public inputs remain independent.
use s from "std/stock"
program "07.03 · Three rings of light" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,reflectionBounces:3,reflectionLayers:1,reflectionBranches:2,
  rayMedia:true,rayMaterials:true,rayTriangles:12,curve:"linear"}

input rear:bool=true
input side:bool=true
input front:bool=true
input ior:vec2=vec2(2.42)
input shift:vec3=vec3(0.0)
input white:bool=false
output indices:vec2=vec2(2.42)
output offsets:vec3=vec3(0.0)
state hideRear:bool=false
state hideSide:bool=false
state hideFront:bool=false
state calibration:bool=false
state bias:vec2=vec2(0.0)
state slide:vec3=vec3(0.0)
uniform matched:bool=false

on key "Digit1" down {hideRear=!hideRear}
on key "Digit2" down {hideSide=!hideSide}
on key "Digit3" down {hideFront=!hideFront}
on key "KeyQ" down {slide.x-=0.16}
on key "KeyA" down {slide.x+=0.16}
on key "KeyW" down {slide.y-=0.16}
on key "KeyS" down {slide.y+=0.16}
on key "KeyE" down {slide.z-=0.16}
on key "KeyD" down {slide.z+=0.16}
on key "KeyJ" down {bias.x-=0.1}
on key "KeyK" down {bias.x+=0.1}
on key "KeyN" down {bias.y-=0.1}
on key "KeyM" down {bias.y+=0.1}
on key "Space" down {calibration=!calibration}
on key "KeyR" down {
  hideRear=false
  hideSide=false
  hideFront=false
  calibration=false
  bias=vec2(0.0)
  slide=vec3(0.0)
}
on tick(_dt){
  let glass=clamp(ior,vec2(1.0),vec2(2.5))
  let rails=clamp(shift,vec3(-0.5),vec3(0.5))
  bias=clamp(bias,vec2(1.0)-glass,vec2(2.5)-glass)
  slide=clamp(slide,vec3(-0.5)-rails,vec3(0.5)-rails)
  indices=glass+bias
  offsets=rails+slide
}

material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04}}
}
material Pane medium {
  surface(f){return Medium{normal:f.normal,rough:0.0,ior:f.tint.x}}
}
material Ring {
  surface(f){
    let p=(f.uv-vec2(0.5))*vec2(f.tint.w,5.6)
    let r2=dot(p,p)
    let d=r2-1.0
    let light=0.02+0.16*exp(-0.9*r2)+0.72*exp(-20.0*d*d)+0.08*exp(-4.0*d*d)
    let rgb=if matched {vec3(1.0)} else {light*f.tint.xyz}
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:rgb}
  }
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(1.6,1.0,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.199337305}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  matched=white||calibration
  // Z = X + 8, then X + Z = 14. The central reflected ray turns
  // from +Z to +X, then from +X to -Z, towards the blue card.
  draw s.Panel with Pane at transform(vec3(0.0,0.0,8.0),yaw(135deg),vec3(6.5,2.6,1.0)) tint vec4(indices.x)
  draw s.Panel with Pane at transform(vec3(6.3,0.0,7.7),yaw(-135deg),vec3(10.2,4.1,1.0)) tint vec4(indices.y)
  if rear && !hideRear{
    let r=transform(vec3(-4.6+offsets.x,0.3,15.0),yaw(180deg),vec3(18.0,4.2,1.0))
    draw s.Panel with Ring at r tint vec4(1.0,0.0,0.0,19.4)
  }
  if side && !hideSide{
    let g=transform(vec3(12.0,0.45,12.35+offsets.y),yaw(-90deg),vec3(18.5,5.6,1.0))
    draw s.Panel with Ring at g tint vec4(0.0,4.0,0.0,13.9)
  }
  if front && !hideFront{
    let b=transform(vec3(6.0+offsets.z,-0.72,3.0),NO_ROTATION,vec3(8.8,6.24,1.0))
    draw s.Panel with Ring at b tint vec4(0.0,0.0,16.0,7.86)
  }
}
