// A uniform strip moves between two independent storage cells.
// The exchange is observed in reverse order relative to the body list.
use e from "std/circuit"
use g from "std/spatial"
use r from "std/rules"
program "贴合与导通" {tick_rate:32hz}
network strip(sink:e.Cell,source:e.Cell,bath:e.Bath,local:r.Choice,user:r.Choice){
  body sink,source
  environment bath
  advance tick
  retain source=5.0,sink=1.0
  rule (source,sink)=local
  override (sink,source)=user
  probe seam(source,sink)
  solve seam
  publish amps=seam,gain=seam_info.gain,automatic=seam_info.automatic,
    normal=seam_info.normal,kind=seam_info.kind,priority=seam_info.source,area=seam_info.area
}
input offset:vec3=vec3(1.0,0.0,0.0)
input density:f32=2.0
input localScale:f32=1.0
input replace:bool=false
input contact:f32=0.0
input resetState:bool=false
output code:i32=0
output amps:f32=0.0
output gain:f32=0.0
output automatic:f32=0.0
output normal:i32=0
output priority:i32=0
output area:f32=0.0
output kind:i32=0
fn box(origin:vec3)->e.Cell{
  return e.Cell{box:g.Box{lo:origin,hi:origin+vec3(1.0)},farads:1.0}
}
on tick(_dt){
  if resetState {strip_reset()}
  let local=if localScale==1.0 {r.inherit()} else {r.multiply(localScale)}
  let user=if replace {r.replace(contact)} else {r.inherit()}
  let room=e.Bath{potential:0.0,density:density}
  code=strip(box(offset),box(vec3(0.0)),room,local,user).status
}
