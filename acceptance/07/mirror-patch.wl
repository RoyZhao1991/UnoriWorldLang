// Two three-panel folds behind the eye. V exchanges just their geometry.
// Space moves the folds across the mirror. Up/Down lift or lower them.
// A/B toggle the two draws, C changes the palette, R restores the initial pose.
use s from "std/stock"
use profile from "std/profile"
program "07.03 · Folded light" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:"scene",rayTriangles:14,curve:"linear"}

// At the four edges, x = 1.8, 0.6, -0.6, -1.8.
// Each fold reverses the slope. The two variants start on opposite slopes.
patch Fold[2](k,u,v) spans(3,1){
  let h=(1.0-2.0*f32(k))*profile.zigzag(1.5*u)
  return vec3(1.8-3.6*u,3.0*(v-0.5)+0.45*h,0.45*h)
}
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.04}}
}
material Foil {
  varying(v){return vec4(v.uv,v.normal.x,v.local.z)}
  surface(f){
    let a=f.attr
    let shine=0.64+0.40*a.z+0.25*a.y-0.20*a.w
    let line=1.0-smoothstep(0.01,0.04,abs(a.y-0.25-0.5*a.x))
    let glow=f.tint.xyz*shine+vec3(0.54,0.45,0.32)*line
    return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:glow}
  }
}
state showA:bool=true
state showB:bool=true
state swap:bool=false
state variant:i32=0
state cool:bool=false
state lift:f32=0.0
on key "KeyA" down {showA=!showA}
on key "KeyB" down {showB=!showB}
on key "Space" down {swap=!swap}
on key "KeyV" down {variant=1-variant}
on key "KeyC" down {cool=!cool}
on key "ArrowUp" down {lift=min(lift+0.6,0.6)}
on key "ArrowDown" down {lift=max(lift-0.6,-0.6)}
on key "KeyR" down {showA=true;showB=true;swap=false;variant=0;cool=false;lift=0.0}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0)) radiance vec3(0.0)
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let x=if swap {2.25} else {-2.25}
  let ink=if cool {vec3(0.38,0.12,0.96)} else {vec3(0.96,0.20,0.05)}
  let light=if cool {vec3(0.16,0.92,0.30)} else {vec3(0.04,0.66,0.95)}
  if showA {
    draw Fold[variant] with Foil at translate(vec3(x,lift,4.0)) tint vec4(ink,1.0)
  }
  if showB {
    draw Fold[1-variant] with Foil at translate(vec3(-x,lift,4.0)) tint vec4(ink,1.0) radiance light
  }
}
