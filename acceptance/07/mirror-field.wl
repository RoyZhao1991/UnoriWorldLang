// Dynamic state arrays on three surfaces behind the eye.
// 1 changes absorption. 2 changes a veil. 3 swaps one emitter.
// R resets the fields. All samples in the mirror share the raster pool.
use s from "std/stock"
use form from "std/form"
program "07.03 · Fields in a mirror" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
  reflectionLayers:3,rayTriangles:18,curve:"linear"}
state dye:[vec4;6]=[vec4(0.0);6]
state veil:[vec4;4]=[vec4(0.0);4]
state panel:[vec4;6]=[vec4(0.0);6]
fn reset(){
  dye[0]=vec4(0.2,0.7,0.0,0.0)
  dye[2]=vec4(0.1,0.0,0.6,0.0)
  dye[4]=vec4(0.1,0.5,0.3,0.0)
  veil[0]=vec4(0.0,0.0,0.0,0.17)
  veil[3]=vec4(0.0,0.0,0.0,0.84)
  panel[0]=vec4(0.82,0.22,0.14,0.0)
  panel[1]=vec4(0.24,0.62,0.94,0.0)
  panel[2]=vec4(0.91,0.28,0.11,0.0)
  panel[3]=vec4(0.08,0.19,0.22,0.0)
  panel[4]=vec4(0.43,0.75,0.08,0.0)
  panel[5]=vec4(0.36,0.11,0.88,0.0)
}
on start {reset()}
on key "Digit1" down {dye[4]=vec4(0.66,0.1,0.25,0.0)}
on key "Digit2" down {veil[3].w=0.07}
on key "Digit3" down {panel[5]=vec4(0.94,0.65,0.01,0.0)}
on key "KeyR" down {reset()}

mesh Cell {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}
}
fn density(uv:vec2)->vec3{return sample_field(dye,3,uv).xyz}
fn pigment(p:vec3)->vec3{return density(vec2(0.5)+0.48*p.xy)}
material Glass medium two_sided {
  surface(f){
    return Medium{normal:f.normal,ior:1.0,boundary:true,rough:0.0,absorption:pigment(f.world)}
  }
}
fn cover(uv:vec2)->f32{return sample_field(veil,2,uv).w}
material Mesh blend {
  surface(f){
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.18,0.72,0.39),
      opacity:cover(vec2(0.5)+0.28*f.world.xy)}
  }
}
fn emitter(uv:vec2)->vec3{return sample_field(panel,2,uv).xyz}
material Screen {
  surface(f){
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:emitter(vec2(0.5)+0.24*f.world.xy)}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.0)) radiance vec3(0.0)
  place Cell with Glass at transform(vec3(0.0,0.0,5.0),NO_ROTATION,vec3(6.0,5.0,1.0))
  place s.Panel with Mesh at transform(vec3(0.0,0.0,7.0),yaw(180deg),vec3(12.0))
  place s.Panel with Screen at transform(vec3(0.0,0.0,8.0),yaw(180deg),vec3(12.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.39479112}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}
