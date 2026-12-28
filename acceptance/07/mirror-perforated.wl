// Two coloured glass panes share the same four coverage samples.
// Space switches between patterned and flat panes. A/B remove a pane.
// F toggles the translucent film, S the two-sided foil, C swaps dyes.
// Left/right slide the patterns apart or together. R restores the view.
use s from "std/stock"
program "07.03 · Apertures" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:4,rayTriangles:12,curve:"linear"}
input first:f32=0.5
input second:f32=0.5
input opacity:f32=0.25
input cut:f32=0.5
state patterned:bool=true
state left:bool=true
state right:bool=true
state film:bool=true
state foil:bool=false
state swap:bool=false
state spread:f32=0.0
uniform rings:bool=true
uniform slide:f32=0.0

on key "Space" down {patterned=!patterned}
on key "KeyA" down {left=!left}
on key "KeyB" down {right=!right}
on key "KeyF" down {film=!film}
on key "KeyS" down {foil=!foil}
on key "KeyC" down {swap=!swap}
on key "ArrowLeft" down {spread=max(-24.0,spread-4.0)}
on key "ArrowRight" down {spread=min(24.0,spread+4.0)}
on key "KeyR" down {
  patterned=true;left=true;right=true;film=true;foil=false;swap=false;spread=0.0
}

material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}
}
material Pane medium {
  surface(f){
    var a=f.tint.w
    if rings {
      let side=if f.world.z<4.0 {-1.0} else {1.0}
      let p=f.world.xy*(180.0/(f.world.z+1.996))-side*vec2(44.0+slide,8.0)
      let q=floor(8.0*p+vec2(0.5))
      let band=(i32(dot(q,q))/67200)%8
      a+=0.5-0.25*abs(f32(band)-4.0)
    }
    return Medium{normal:f.normal,ior:1.0,rough:0.0,thickness:0.5,absorption:f.tint.xyz,coverage:a}
  }
}
material Film blend {
  surface(f){return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:vec3(0.25,0.04,0.48),opacity:f.tint.w}}
}
material Foil two_sided {
  surface(f){return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:vec3(0.08,0.74,0.52),opacity:f.tint.w}}
}
material Lamp {
  surface(f){
    let p=f.world.xy
    let a=p-vec2(2.0,0.4)
    let b=p+vec2(2.0,0.4)
    let light=vec3(0.015,0.025,0.065)+vec3(0.76,0.83,0.86)*exp(-0.16*dot(a,a))
      +vec3(0.91,0.82,0.64)*exp(-0.16*dot(b,b))
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:light}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))
  place s.Panel with Lamp at transform(vec3(0.0,0.0,6.004),quat(0.0,1.0,0.0,0.0),vec3(15.0,9.0,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  rings=patterned
  slide=spread
  let back=quat(0.0,1.0,0.0,0.0)
  let size=vec3(15.0,9.0,1.0)
  let amber=vec3(0.16,2.2,5.6)
  let blue=vec3(4.8,0.85,0.125)
  if left {
    let dye=if swap {blue} else {amber}
    draw s.Panel with Pane at transform(vec3(0.0,0.0,3.004),back,size) tint vec4(dye,first)
  }
  if film {
    draw s.Panel with Film at transform(vec3(0.0,0.0,4.004),back,size) tint vec4(opacity)
  }
  if right {
    let dye=if swap {amber} else {blue}
    draw s.Panel with Pane at transform(vec3(0.0,0.0,4.504),back,size) tint vec4(dye,second)
  }
  if foil {
    draw s.Panel with Foil at transform(vec3(0.0,0.0,5.504),NO_ROTATION,size) tint vec4(cut)
  }
}
