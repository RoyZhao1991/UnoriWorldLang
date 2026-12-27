// Switch between a solid model, its wireframe, a fixed-direction contour,
// and a sampled point surface. Every representation uses the same mesh.
use stock from "std/stock"
use s from "std/sampling"
input phase:f32= -1.0
state time:f32=0.0
state layer:vec4=vec4(1.0,0.0,0.0,0.0)
const edges:[vec4;8192]=sample_mesh(stock.Block,"wire")
const rim:[vec4;8192]=sample_mesh(stock.Block,"outline",vec3(1.0,1.0,3.0))
const skin:[vec4;8192]=sample_mesh(stock.Block,"surface")
storage wire:[vec4;8192] from edges
storage contour:[vec4;8192] from rim
storage cloudPoints:[vec4;8192] from skin
storage weights:[vec4;1] from layer
storage points:[vec4;8192]
storage paint:[vec4;8192]
on tick(dt){
  time+=dt
  layer=s.layers(if phase<0.0{0.5-0.5*cos(0.6*time)}else{phase})
}
compute location(i) frame -> points{
  let w=weights[0]
  return vec4(wire[i].xyz*(w.x+w.y)+contour[i].xyz*w.z+cloudPoints[i].xyz*w.w,1.0-w.x)
}
compute opacity(i) frame -> paint{
  let w=weights[0]
  return vec4(0.25+w.w*0.5,0.7,1.0,0.22*w.y+0.16*w.z+0.8*w.w)
}
cloud {count:8192,positions:"points",colors:"paint",life:0,radius:1.4,additive:true}
material Form blend {
  surface(f){return Surface{albedo:vec3(0.3,0.5,0.88),normal:f.normal,opacity:f.tint.w}}
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(2.0,2.0,6.0),look:vec3(0.0)}
  if layer.x>0.0{draw stock.Block with Form at Transform{} tint vec4(1.0,1.0,1.0,layer.x)}
}
