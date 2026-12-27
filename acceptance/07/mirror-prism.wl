// Look into the mirror at a right-angle prism behind the eye.
// J/K vary the index across the critical angle. 1/2 independently hide
// the amber side ring and the blue rear stripes. Space clears the dye.
// R restores the public input settings.
use s from "std/stock"
program "07.03 · Critical angle" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
  reflectionBounces:2,reflectionLayers:4,rayTriangles:14,curve:"linear"}

input ior:f32=1.45
input absorption:vec3=vec3(0.018,0.052,0.097)
input side:bool=true
input rear:bool=true
output indexOfGlass:f32=1.45
state bias:f32=0.0
state clearGlass:bool=false
state hideSide:bool=false
state hideRear:bool=false
uniform glass:vec4=vec4(0.018,0.052,0.097,1.45)

on key "KeyJ" down {bias-=0.02}
on key "KeyK" down {bias+=0.02}
on key "Digit1" down {hideSide=!hideSide}
on key "Digit2" down {hideRear=!hideRear}
on key "Space" down {clearGlass=!clearGlass}
on key "KeyR" down {bias=0.0;clearGlass=false;hideSide=false;hideRear=false}
on tick(_dt){
  let base=clamp(ior,1.0,2.5)
  bias=clamp(bias,1.0-base,2.5-base)
  indexOfGlass=base+bias
}

// Extrude one right triangle along Y. Share all six corners and wind
// each face outwards. The hypotenuse lies on Z = X + 10.
mesh Prism {
  crease(20deg)
  let a=vert(vec3(-4.0,-4.0,6.0))
  let b=vert(vec3(4.0,-4.0,6.0))
  let c=vert(vec3(4.0,-4.0,14.0))
  let d=vert(vec3(-4.0,4.0,6.0))
  let e=vert(vec3(4.0,4.0,6.0))
  let f=vert(vec3(4.0,4.0,14.0))
  tri(a,b,c)
  tri(d,f,e)
  quad(a,d,e,b)
  quad(b,e,f,c)
  quad(c,f,d,a)
}
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.04}}
}
material Glass medium two_sided {
  surface(f){
    return Medium{normal:f.normal,boundary:true,rough:0.0,ior:glass.w,absorption:glass.xyz}
  }
}
material Ring {
  surface(f){
    let p=vec2(f.world.z-10.0,f.world.y)
    let d=dot(p,p)-2.2
    let band=exp(-2.3*d*d)
    let rgb=vec3(0.22+0.04*p.x+0.45*band,0.15+0.03*p.y+0.18*band,0.0)
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:rgb,unlit:true}
  }
}
material Stripes {
  surface(f){
    let wave=0.5+0.5*cos(0.9*f.world.x+1.1*f.world.y)
    let rgb=vec3(0.0,0.14+0.18*wave,0.30+0.012*f.world.x+0.20*wave)
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:rgb,unlit:true}
  }
}
sky(_d){return vec3(0.0)}
world{
  // The primary mirror absorbs returns from the glass entrance.
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(1.4,0.9,1.0)) radiance vec3(0.0)
  place Prism with Glass at Transform{}
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.199337305}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let loss=if clearGlass {vec3(0.0)} else {max(vec3(0.0),absorption)}
  glass=vec4(loss,indexOfGlass)
  if side && !hideSide{
    draw s.Panel with Ring at transform(vec3(11.0,0.0,10.0),yaw(-90deg),vec3(9.0,8.0,1.0))
  }
  if rear && !hideRear{
    draw s.Panel with Stripes at transform(vec3(0.0,0.0,20.0),yaw(180deg),vec3(24.0,8.0,1.0))
  }
}
