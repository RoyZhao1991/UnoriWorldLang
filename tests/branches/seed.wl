use fold from "std/fold"
program "Critical branches" { tick_rate:60hz }
input d:vec2=vec2(0.0)
output answer:vec4=vec4(0.0)
storage distances:[vec2;32768]
storage seeds:[vec4;32768]

fn solve(v:vec2)->vec4{
  let r=fold.inverse(v.x,v.y)
  return vec4(r.offset,r.origin+2.0*f32(r.status))
}
on tick(_dt){answer=solve(d)}
compute invert(i) tick -> seeds {return solve(distances[i])}
on view(_a){camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0)}}
