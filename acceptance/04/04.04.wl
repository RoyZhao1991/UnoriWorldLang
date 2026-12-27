// A sampled cube becomes a toroidal surface with unequal mesh topology.
// This path transports points. It does not claim a continuous triangle map.
use stock from "std/stock"
use f from "std/form"
use s from "std/sampling"
use c from "std/change"
mesh Loop {f.loopTube(vec3(0.0),vec3(1.35,0.0,0.0),vec3(0.0,1.35,0.0),0.28,0.008)}
const left:[vec4;16384]=sample_mesh(stock.Block,"surface")
const right:[vec4;10240]=sample_mesh(Loop,"surface")
const links:[vec4;16384]=match_samples(left,right)
input phase:f32= -1.0
state time:f32=0.0
state progress:f32=0.0
storage startPos:[vec4;16384] from left
storage endPos:[vec4;10240] from right
storage pairs:[vec4;16384] from links
storage clock:[f32;1] from progress
storage points:[vec4;16384]
storage paint:[vec4;16384]
on tick(dt){
  time+=dt
  progress=if phase<0.0 {0.5-0.5*cos(time)} else {saturate(phase)}
}
compute location(i) frame -> points{
  let l=s.decode(pairs[i])
  let a=startPos[l.source].xyz
  let b=endPos[l.target].xyz
  let q=s.path(a,b,vec3(0.0,0.1*a.x,0.3*a.y),clock[0])
  return vec4(q,s.mass(pairs[i],16384,10240,c.ease(clock[0])))
}
compute opacity(i) frame -> paint{
  let t=c.ease(clock[0])
  let rgb=mix(vec3(0.12,0.77,1.0),vec3(1.0,0.46,0.14),t)
  return vec4(rgb,0.45*16384.0*points[i].w)
}
cloud {count:16384,positions:"points",colors:"paint",life:0,radius:1.1,additive:true}
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(1.0,1.0,5.0),look:vec3(0.0)}}
