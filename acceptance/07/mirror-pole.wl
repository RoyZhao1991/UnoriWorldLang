// Probe (196,90) at 320 x 180, away from the mirror's central ray.
// 0 is the pole. 1 and 2 straddle X, 3 and 4 straddle Y, 5 tilts by 30° in azimuth.
// G inserts flat glass. B toggles the stop. R turns the assembly 180° about Y.
// P selects a single direction, S restores the 0.53° solar disk.
use s from "std/stock"
use form from "std/form"
program "07.03 · Polar stop" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:"scene",rayTriangles:18,reflectionLayers:2,rayMediumDepth:1,curve:"linear"}

state tilt:vec2=vec2(0.0)
on key "Digit0" down {tilt=vec2(0.0)}
on key "Digit1" down {tilt=vec2(-0.000001,0.0)}
on key "Digit2" down {tilt=vec2(0.000001,0.0)}
on key "Digit3" down {tilt=vec2(0.0,-0.000001)}
on key "Digit4" down {tilt=vec2(0.0,0.000001)}
on key "Digit5" down {tilt=0.000001*vec2(cos(30deg),sin(30deg))}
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
  let beam=vec3(tilt,-1.0)
  sun{dir:q*beam,color:vec3(0.45),ambient:0.0,source_angle:size}
  grade{bloom:0.0,vignette:0.0}
  draw s.Panel with Silver at transform(vec3(0.0),q,vec3(2.0,1.2,1.0)) radiance vec3(0.0)
  draw s.Panel with Screen at transform(q*vec3(0.0,0.0,12.0),q*turn,vec3(10.0,6.0,1.0))
  if glass {
    draw Cell with Lens at transform(q*vec3(1.135,0.0,7.0),q,vec3(0.16,0.8,1.0))
  }
  if blocked {
    draw s.Panel with Silver at transform(q*vec3(2.14171,0.0,5.5),q,vec3(2.0,4.0,1.0)) radiance vec3(0.0)
  }
}
