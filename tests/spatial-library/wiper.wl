// Two 2-by-2 pads, 1 mm gap. A movable brush spans one or both pads.
// No explicit electrical links or KCL equations in the scene.
use dc from "dc.wl"

network bus(ground:dc.Return,brush:dc.Electrode,left:dc.Electrode,right:dc.Electrode,drive:f32){
  environment ground
  body brush,left,right
  inject brush=drive
  probe first(left,brush)
  probe second(brush,right)
  probe direct(ground,brush)
  solve brush,left,right,first,second,direct
}

input position:f32=1.5
input gap:f32=0.0
input drive:f32=1.0
input contact:f32=2.0
input leak:f32=0.03125
input reference:f32=0.0
input via:f32=0.25
output code:i32=0
output volts:vec3=vec3(0.0)
output amps:vec3=vec3(0.0)
output areas:vec3=vec3(0.0)
output direction:i32=0
output mismatch:f32=0.0

on tick(_dt){
  let ground=dc.Return{potential:reference,contact:contact,leak:leak}
  let left=dc.Electrode{lo:vec3(0.0),hi:vec3(2.0,2.0,0.5),via:1.0}
  let right=dc.Electrode{lo:vec3(3.0,0.0,0.0),hi:vec3(5.0,2.0,0.5),via:2.0}
  let at=vec3(position,0.0,0.5+gap)
  let brush=dc.Electrode{lo:at,hi:at+vec3(2.0,2.0,0.5),via:via}
  let v=bus(ground,brush,left,right,drive)
  code=v.status
  mismatch=v.residual
  volts=vec3(v.brush,v.left,v.right)
  amps=vec3(v.first,v.second,v.direct)
  areas=vec3(v.first_info.area,v.second_info.area,v.direct_info.area)
  direction=v.first_info.normal
}
