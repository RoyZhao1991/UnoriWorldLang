// One model surface, one GPU slot per sample. Alpha is written explicitly.
use stock from "std/stock"
use c from "std/change"
input phase:f32= -1.0
state seconds:f32=0.0
state blend:f32=0.0
const surfacePoints:[vec4;16384]=sample_mesh(stock.Block,"surface")
storage src:[vec4;16384] from surfacePoints
storage progress:[f32;1] from blend
storage points:[vec4;16384]
storage paint:[vec4;16384]
on tick(dt){
  seconds+=dt
  let u=if phase<0.0{0.5-0.5*cos(seconds)}else{saturate(phase)}
  blend=c.ease(u)
}
compute location(i) frame -> points{
  let x=src[i].xyz
  let t=progress[0]
  // Model weight (1-t) plus total particle weight equals one.
  return vec4(mix(x,normalize(x)*1.85,t),t/16384.0)
}
compute opacity(i) frame -> paint{
  return vec4(0.08,0.56,1.0,0.55*16384.0*points[i].w)
}
cloud {count:16384,positions:"points",colors:"paint",life:0,radius:1.15,additive:true}
material Shell blend {
  surface(f){return Surface{albedo:vec3(0.0),normal:f.normal,unlit:true,glow:vec3(1.0,0.4,0.12),opacity:f.tint.w}}
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(2.0,1.0,6.0),look:vec3(0.0)}
  if blend<1.0{draw stock.Block with Shell at Transform{} tint vec4(1.0,1.0,1.0,1.0-blend)}
}
