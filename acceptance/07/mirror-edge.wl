// Probe (160,90) at 320 x 180. 1 and 2 straddle |sun.z| = 0.9.
// 0 selects the threshold. 3 and 4 use a wider bracket.
// 5 through 8 visit both ends and midpoints of the ring transitions.
// 9 and I test partial weights on either side of the midpoint.
// T moves the stop with the beam so it stays partly visible through glass.
// G inserts flat glass. B toggles the stop. R turns the assembly 180° about Y.
// P selects a single direction, S restores the 0.53° solar disk.
use s from "std/stock"
use form from "std/form"
program "07.03 · Oblique stop" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:"scene",rayTriangles:18,reflectionLayers:2,rayMediumDepth:1,curve:"linear"}

state z:f32=0.899999
on key "Digit0" down {z=0.9}
on key "Digit1" down {z=0.899999}
on key "Digit2" down {z=0.900001}
on key "Digit3" down {z=0.89999}
on key "Digit4" down {z=0.90001}
on key "Digit5" down {z=0.85}
on key "Digit6" down {z=0.875}
on key "Digit7" down {z=0.925}
on key "Digit8" down {z=0.95}
on key "Digit9" down {z=0.8875}
on key "KeyI" down {z=0.9125}
state follow:bool=false
on key "KeyT" down {follow=!follow}
state glass:bool=false
state blocked:bool=true
state reverse:bool=false
state size:f32=0.53deg
on key "KeyG" down {glass=!glass}
on key "KeyB" down {blocked=!blocked}
on key "KeyR" down {reverse=!reverse}
on key "KeyP" down {size=0.0}
on key "KeyS" down {size=0.53deg}

mesh Cell {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Silver {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}
}
material Screen {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.5,0.6,0.7),rough:0.8,ior:1.0}}
}
material Lens medium two_sided {
  surface(f){
    return Medium{normal:f.normal,boundary:true,rough:0.0,ior:1.5,caustics:1.0,
      absorption:vec3(0.04,0.08,0.16)}
  }
}
sky(_d){return vec3(0.0)}
on view(_a){
  let turn=quat(0.0,1.0,0.0,0.0)
  let q=if reverse {turn} else {NO_ROTATION}
  camera{eye:q*vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.39479112}
  let radial=vec2(cos(30deg),sin(30deg))
  let beam=vec3(radial*sqrt(1.0-z*z),-z)
  sun{dir:q*beam,color:vec3(0.45),ambient:0.0,source_angle:size}
  grade{bloom:0.0,vignette:0.0}
  draw s.Panel with Silver at transform(vec3(0.0),q,vec3(2.0,1.2,1.0)) radiance vec3(0.0)
  draw s.Panel with Screen at transform(q*vec3(0.0,0.0,12.0),q*turn,vec3(10.0,6.0,1.0))
  if glass {
    draw Cell with Lens at transform(q*vec3(2.25*radial,7.0),q,vec3(1.0,0.8,1.0))
  }
  if blocked {
    let edge=vec2(cos(14deg),sin(14deg))
    let pose=axis_angle(vec3(0.0,0.0,1.0),14deg)
    let r=sqrt(1.0-z*z)
    let shift=if glass {4.5/z+2.0/sqrt(2.25-r*r)} else {6.5/z}
    let center=if follow {shift*r*cos(16deg)+1.0028} else {4.028}
    draw s.Panel with Silver at transform(q*vec3(center*edge,5.5),q*pose,vec3(2.0,4.0,1.0)) radiance vec3(0.0)
  }
}
