// One equation, CPU and GPU. The search gets a physical bound on the
// displacement from the flat solution; no precomputed solutions or seeds.
use law from "./law.wl"
use solve from "std/solve"
program "Bounded inverse" {tick_rate:60hz}
input parameters:vec4=vec4(0.0,0.0,-0.6,0.0)
input settings:vec4=vec4(0.0,1.0e-7,9.0,0.065)
output first:vec4=vec4(0.0)
output second:vec4=vec4(0.0)
output third:vec4=vec4(0.0)
output fourth:vec4=vec4(0.0)
storage queries:[vec4;16384]
storage options:[vec4;16384]
storage results:[vec4;65536]
fn inverse(p:vec4,s:vec4)->solve.Candidates2{
  return law.refract_search(vec2(-s.w),vec2(s.w),s.y,i32(s.z),p.xy,p.zw,s.x)
}
fn read(r:solve.Candidates2,k:i32)->vec4{
  if k==0{return vec4(r.a,f32(r.count))}
  if k==1{return vec4(r.b,f32(r.failed))}
  if k==2{return vec4(r.c,f32(r.overflow))}
  return vec4(r.d,f32(r.status))
}
on tick(_dt){
  let r=inverse(parameters,settings)
  first=read(r,0)
  second=read(r,1)
  third=read(r,2)
  fourth=read(r,3)
}
// Four vec4 records per query. The probe repeats the computation per
// record and is deliberately excluded from any production frame timing.
compute capture(i) tick -> results {
  return read(inverse(queries[i/4],options[i/4]),i%4)
}
on view(_a){camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0)}}
