// 1/2/3 set the exit curvature to 0, -0.1, +0.1. Space shifts its centre.
// 4/5/6 set caustics to 0, 0.5, 1. With flat glass, 7 removes the stop,
// 8 blocks the bent central ray and 9 blocks only the straight ray.
// I changes the index. G and S toggle glass and sun. R resets all controls.
use s from "std/stock"
use form from "std/form"
program "07.03 · Folded sunlight" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:"scene",rayTriangles:18,reflectionLayers:2,rayMediumDepth:1,curve:"linear"}

state k:f32=0.1
state shift:f32=0.0
state focus:f32=1.0
state ior:f32=1.5
state glass:bool=true
state daylight:bool=true
state stopX:f32=0.0
on key "Digit1" down {k=0.0}
on key "Digit2" down {k=-0.1}
on key "Digit3" down {k=0.1}
on key "Space" down {shift=0.2-shift}
on key "Digit4" down {focus=0.0}
on key "Digit5" down {focus=0.5}
on key "Digit6" down {focus=1.0}
on key "Digit7" down {stopX=0.0}
on key "Digit8" down {stopX=4.248}
on key "Digit9" down {stopX=4.875}
on key "KeyI" down {ior=2.5-ior}
on key "KeyG" down {glass=!glass}
on key "KeyS" down {daylight=!daylight}
on key "KeyR" down {k=0.1;shift=0.0;focus=1.0;ior=1.5;glass=true;daylight=true;stopX=0.0}

mesh Cell {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Silver {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}
}
material Screen {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.5,0.6,0.7),rough:0.8,ior:1.0}}
}
material Lens medium two_sided {
  surface(f){
    var n=f.normal
    if n.z>0.5 {
      let slope=f.tint.x*vec2(f.world.x-3.0-f.tint.y,f.world.y)
      n=normalize(vec3(slope,1.0))
    }
    return Medium{normal:n,boundary:true,rough:0.0,ior:f.tint.w,caustics:f.tint.z,
      absorption:vec3(0.04,0.08,0.16)}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Silver at transform(vec3(0.0),NO_ROTATION,vec3(2.0,1.2,1.0)) radiance vec3(0.0)
  place s.Panel with Screen at transform(vec3(0.0,0.0,12.0),quat(0.0,1.0,0.0,0.0),vec3(10.0,6.0,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.39479112}
  sun{dir:vec3(0.6,0.0,-0.8),color:vec3(if daylight {0.45} else {0.0}),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  if glass {
    draw Cell with Lens at transform(vec3(3.6,0.0,7.0),NO_ROTATION,vec3(1.9,2.0,1.0)) tint vec4(k,shift,focus,ior)
  }
  if stopX>0.0 {
    draw s.Panel with Silver at transform(vec3(stopX,0.0,5.5),NO_ROTATION,vec3(0.44,4.0,1.0)) radiance vec3(0.0)
  }
}
