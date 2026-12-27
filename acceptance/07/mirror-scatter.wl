// Light shafts behind the eye, seen through the mirror at Z=0.
// 1 / 2 toggle the warm and cool lights. Space switches to pure absorption
// at exactly the same extinction. B moves a vane into the beam.
// Left / Right turn the lights. Up / Down change the phase. R restores.
use s from "std/stock"
use form from "std/form"
program "07.03 · 光束 / LIGHT SHAFTS" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
  rayScatterSteps:16,reflectionLayers:2,rayTriangles:32,curve:"aces"}

state amber:bool=true
state blue:bool=true
state vane:bool=false
state haze:bool=true
state turn:f32=0.0
state g:f32=0.15
on key "Digit1" down {amber=!amber}
on key "Digit2" down {blue=!blue}
on key "KeyB" down {vane=!vane}
on key "Space" down {haze=!haze}
on key "ArrowLeft" down {turn=max(-0.44,turn-0.08)}
on key "ArrowRight" down {turn=min(0.44,turn+0.08)}
on key "ArrowUp" down {g=min(0.9,g+0.15)}
on key "ArrowDown" down {g=max(-0.9,g-0.15)}
on key "KeyR" down {amber=true;blue=true;vane=false;haze=true;turn=0.0;g=0.15}

mesh Tank {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Mist medium two_sided {
  surface(f){
    let loss=vec3(0.46,0.48,0.54)
    let mist=loss*f.tint.x
    return Medium{normal:f.normal,ior:1.0,boundary:true,rough:0.0,
      absorption:loss-mist,scattering:mist,phase:f.tint.y}
  }
}
material Mirror {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.0}}}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(4.0)) radiance vec3(0.0)
  place s.Panel with s.Lamp at transform(vec3(0.0,0.0,8.0),yaw(180deg),vec3(20.0)) radiance vec3(0.015,0.031,0.07)
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.54}
  grade{bloom:0.0,vignette:0.0}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  let fog=if haze {0.91} else {0.0}
  draw Tank with Mist at transform(vec3(0.0,0.0,5.0),NO_ROTATION,vec3(5.0,3.5,1.25)) tint vec4(fog,g,0.0,1.0)
  if amber {
    light{at:vec3(-2.45,1.29,5.3),color:vec3(96.0,26.0,3.0),radius:7.0,
      axis:vec3(1.0,-0.55+turn,-0.12),cone:9deg}
  }
  if blue {
    light{at:vec3(2.45,1.29,4.7),color:vec3(2.0,41.0,115.0),radius:7.0,
      axis:vec3(-1.0,-0.55-turn,0.12),cone:9deg}
  }
  if vane {
    draw Tank with s.Lamp at transform(vec3(-1.32,0.64,5.15),NO_ROTATION,vec3(0.04,0.11,0.45)) radiance vec3(0.001)
  }
}
