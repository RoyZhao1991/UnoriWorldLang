use geo from "std/spatial"
use sweep from "std/sweep"

struct Query {flags:vec4,times:vec4,entry:vec3,exit:vec3}
fn inspect(lo:vec3,hi:vec3,move:vec3,p:vec3,q:vec3,other:vec3)->Query{
  let r=sweep.boxes(geo.Box{lo:lo,hi:hi},move,geo.Box{lo:p,hi:q},other)
  return Query{
    flags:vec4(f32(r.status),if r.hit{1.0}else{0.0},f32(r.initial),if r.instant{1.0}else{0.0}),
    times:vec4(r.enter,r.leave),entry:r.entryAxes,exit:r.exitAxes}
}
input loA:vec3=vec3(0.0)
input hiA:vec3=vec3(1.0)
input da:vec3=vec3(0.0)
input loB:vec3=vec3(0.0)
input hiB:vec3=vec3(1.0)
input db:vec3=vec3(0.0)
output flags:vec4=vec4(0.0)
output times:vec4=vec4(0.0)
output entryAxes:vec3=vec3(0.0)
output exitAxes:vec3=vec3(0.0)
on tick(dt){
  let r=inspect(loA,hiA,da,loB,hiB,db)
  flags=r.flags
  times=r.times
  entryAxes=r.entry
  exitAxes=r.exit
}

// All four outputs are computed in parallel from the same .wl routine.
// Each row carries a unique tag and its complement to detect stale batches.
const LANES:i32=723
storage poses:[vec4;6*LANES]
storage observations:[vec4;4*LANES]
compute evaluate(index,step,dt) tick -> observations{
  let i=index%LANES*6
  let r=inspect(poses[i].xyz,poses[i+1].xyz,poses[i+2].xyz,poses[i+3].xyz,poses[i+4].xyz,poses[i+5].xyz)
  if index<LANES{return r.flags}
  if index<2*LANES{return r.times}
  if index<3*LANES{return vec4(r.entry,poses[i].w)}
  return vec4(r.exit,poses[i+1].w)
}
