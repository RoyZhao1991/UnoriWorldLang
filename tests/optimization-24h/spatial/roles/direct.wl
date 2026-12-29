// Two plain aliases, one external law instance. No local adapters.
use foil from "../../../spatial-library/dc.wl"
use metal from "../../../spatial-library/dc.wl"

network bridge(left:foil.Electrode,datum:metal.Return,slider:metal.Electrode,right:foil.Electrode,voltage:f32){
  environment datum
  fixed rail=voltage
  link lead(rail,left)=2.0
  probe back(slider,left)
  probe bare(left,datum)
  solve left,right,lead,back,bare
}

input travel=0.0
input clearance=0.0
input density=0.5
input drive=6.0
input zero=0.0
output code=0
output residual=0.0
output inlet=0.0
output outlet=0.0
output amps=0.0
output reverseAmps=0.0
output normal=0
output area=0.0
output freeArea=0.0
output appliedGain=0.0
on tick(_dt){
  let a=foil.Electrode{lo:vec3(-clearance,0.0,0.0),hi:vec3(1.0-clearance,4.0,2.0),via:0.0}
  let b=metal.Electrode{lo:vec3(1.0,travel,0.0),hi:vec3(3.0,4.0+travel,2.0),via:0.0}
  let c=foil.Electrode{lo:vec3(3.0,0.0,0.0),hi:vec3(4.0,4.0,2.0),via:0.5}
  let ref=metal.Return{potential:zero,contact:density,leak:0.0}
  let r=bridge(a,ref,b,c,zero+drive)
  code=r.status
  if code!=0{return}
  residual=r.residual
  inlet=r.left
  outlet=r.right
  amps=r.lead
  reverseAmps=r.back
  normal=r.back_info.normal
  area=r.back_info.area
  freeArea=r.bare_info.area
  appliedGain=r.back_info.gain
}
