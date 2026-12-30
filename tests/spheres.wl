use sweep from "std/sweep"

struct Query {flags:vec4,times:vec4,reason:i32}
fn inspect(a:vec4,da:vec3,b:vec4,db:vec3)->Query{
  let r=sweep.spheres(sweep.Sphere{center:a.xyz,radius:a.w},da,sweep.Sphere{center:b.xyz,radius:b.w},db)
  return Query{flags:vec4(f32(r.status),if r.hit{1.0}else{0.0},f32(r.initial),if r.instant{1.0}else{0.0}),
    times:vec4(r.enter,r.leave),reason:r.reason}
}
input ballA:vec4=vec4(0.0,0.0,0.0,1.0)
input da:vec3=vec3(0.0)
input ballB:vec4=vec4(0.0,0.0,0.0,1.0)
input db:vec3=vec3(0.0)
output flags:vec4=vec4(0.0)
output times:vec4=vec4(0.0)
output reason:i32=0
on tick(dt){
  let r=inspect(ballA,da,ballB,db)
  flags=r.flags
  times=r.times
  reason=r.reason
}

const LANES:i32=64
storage poses:[vec4;4*LANES]
storage observations:[vec4;3*LANES]
compute evaluate(index,step,dt) tick -> observations{
  let i=index%LANES*4
  let r=inspect(poses[i],poses[i+1].xyz,poses[i+2],poses[i+3].xyz)
  if index<LANES{return r.flags}
  if index<2*LANES{return r.times}
  return vec4(f32(r.reason),poses[i+1].w,poses[i+3].w,0.0)
}
