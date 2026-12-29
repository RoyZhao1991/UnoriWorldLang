// Input lengths are in mm. The driver and local policies carry no geometry.
use pad from "coating.wl"
use rule from "std/rules"

network stack(left:pad.Foil,datum:pad.Base,slider:pad.Foil,spacer:pad.Foil,right:pad.Foil,
              source:pad.Driver,surface:rule.Choice,hand:rule.Choice){
  environment datum
  fixed rail=source.voltage
  link lead(rail,left)=source.conductance
  rule (left,slider)=surface
  override (slider,left)=hand
  probe back(slider,left)
  probe bare(left,datum)
  solve left,right,lead,back,bare
}

input travel=0.0
input clearance=0.0
input density=0.5
input drive=6.0
input zero=0.0
input coat=1.0
input isolate=false
output code=0
output residual=0.0
output inlet=0.0
output outlet=0.0
output amps=0.0
output reverseAmps=0.0
output normal=0
output sourceId=0
output area=0.0
output freeArea=0.0
output inferredGain=0.0
output appliedGain=0.0

on tick(_dt){
  let a=pad.plate(-clearance,1.0-clearance,0.0)
  let b=pad.plate(1.0,2.0,travel)
  let insert=pad.plate(2.0,3.0,0.0)
  let c=pad.plate(3.0,4.0,0.0,0.5)
  let feed=pad.Driver{voltage:zero+drive,conductance:2.0}
  let finish=if coat==1.0 {rule.inherit()} else {rule.multiply(coat)}
  let local=if isolate {rule.disable()} else {rule.inherit()}
  let r=stack(a,pad.base(zero,density),b,insert,c,feed,finish,local)
  code=r.status
  if code!=0{return}
  residual=r.residual
  inlet=r.left
  outlet=r.right
  amps=r.lead
  reverseAmps=r.back
  normal=r.back_info.raw.normal
  sourceId=r.back_info.source
  area=r.back_info.area
  freeArea=r.bare_info.area
  inferredGain=r.back_info.raw.gain
  appliedGain=r.back_info.gain
}
