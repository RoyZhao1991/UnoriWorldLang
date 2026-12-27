// The camera at z=2 sees only the mirror. Two sheets and a backing
// surface stand behind the eye. Swap their depth order without changing
// the order of the draws. The cross-fade takes place in linear light.
use s from "std/stock"
program "Layers in a mirror" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,reflectionLayers:2,rayMaterials:true,rayTriangles:8,curve:"linear"}
input orange:f32=0.65
input cyan:f32=0.45
input swap:bool=false
input hide:bool=false
input reverse:bool=false
input slide:f32=0.0
state invert:bool=false
state solo:bool=false
on key "Space" down {invert=!invert}
on key "KeyB" down {solo=!solo}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04,glow:vec3(0.03,0.04,0.07)}}
}
material Film blend {
  surface(f){
    let stripe=0.6+0.4*cos(TAU*(3.0*f.uv.x+f.uv.y))
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:f.tint.xyz,opacity:f.tint.w*stripe,unlit:true}
  }
}
material Ground {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(0.08,0.16,0.56),unlit:true}}
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at Transform{scale:vec3(4.0,2.4,1.0)}
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let flip=swap!=invert
  let nearZ=if flip {4.0} else {3.0}
  let farZ=7.0-nearZ
  let back=quat(0.0,1.0,0.0,0.0)
  let orient=if reverse {NO_ROTATION} else {back}
  draw s.Panel with Film at transform(vec3(slide,0.0,nearZ),orient,vec3(5.0,3.2,1.0)) tint vec4(0.95,0.19,0.055,orange)
  draw s.Panel with Film at transform(vec3(0.0,0.0,farZ),back,vec3(5.0,3.2,1.0)) tint vec4(0.02,0.89,0.75,cyan)
  if !(hide||solo){
    draw s.Panel with Ground at transform(vec3(0.0,0.0,5.0),back,vec3(10.0,7.0,1.0))
  }
}
