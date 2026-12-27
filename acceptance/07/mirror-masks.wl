// Space swaps the two pierced panels. B removes the violet blend film.
// M toggles between a ripple pattern and uniform coverage. V switches to
// the mirror's virtual camera for comparison with primary raster coverage.
use s from "std/stock"
program "07.03 · Interleaved masks" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,reflectionLayers:3,rayMaterials:true,rayTriangles:10,curve:"linear"}
input coral:f32=0.5
input teal:f32=0.5
input violet:f32=0.3
state swap:bool=false
state film:bool=true
state direct:bool=false
state patterned:bool=true
uniform waves:bool=true
on key "Space" down {swap=!swap}
on key "KeyB" down {film=!film}
on key "KeyM" down {patterned=!patterned}
on key "KeyV" down {direct=!direct}

material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04}}
}
fn ripples(p:vec2,center:f32)->f32 {
  let q=p-vec2(center,0.0)
  return 0.47*cos(6.0*length(q)-1.75*q.x)
}
material Screen two_sided {
  surface(f){
    let center=if f.tint.x>0.5 {-1.1} else {1.1}
    let a=f.tint.w+if waves {ripples(f.world.xy,center)} else {0.0}
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:f.tint.xyz,opacity:a}
  }
}
material Film blend {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.28,0.06,0.54),opacity:f.tint.w}}
}
material Ground {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.015,0.027,0.082)}}
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Ground at transform(vec3(0.0,0.0,5.0),quat(0.0,1.0,0.0,0.0),vec3(13.0,7.5,1.0))
}
on view(_a){
  waves=patterned
  if direct {
    camera{eye:vec3(0.0,0.0,-1.996),look:vec3(0.0,0.0,5.0),fov:0.927295218}
  }else{
    camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
    draw s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))
  }
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let coralZ=if swap {4.0} else {3.0}
  let back=quat(0.0,1.0,0.0,0.0)
  let size=vec3(13.0,7.5,1.0)
  draw s.Panel with Screen at transform(vec3(0.0,0.0,coralZ),NO_ROTATION,size) tint vec4(0.92,0.18,0.06,coral)
  draw s.Panel with Screen at transform(vec3(0.0,0.0,7.0-coralZ),back,size) tint vec4(0.035,0.71,0.86,teal)
  if film {
    draw s.Panel with Film at transform(vec3(0.0,0.0,3.5),back,size) tint vec4(0.0,0.0,0.0,violet)
  }
}
