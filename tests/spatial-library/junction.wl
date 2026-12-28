// Same electrical vocabulary. No probes, one requested voltage, X contact.
use electrical from "dc.wl"
network port(a:electrical.Electrode,b:electrical.Electrode,ret:electrical.Return,amps:f32){
  body b,a
  environment ret
  inject a=amps
  solve a
}

input separation:f32=0.0
input current:f32=4.0
output volts:f32=0.0
output code:i32=0

on tick(_dt){
  let a=electrical.Electrode{lo:vec3(0.0),hi:vec3(0.5,2.0,2.0),via:0.0}
  let b=electrical.Electrode{lo:vec3(0.5+separation,0.0,0.0),hi:vec3(1.0+separation,2.0,2.0),via:2.0}
  let ret=electrical.Return{potential:1.25,contact:2.0,leak:0.0}
  let q=port(a,b,ret,current)
  volts=q.a
  code=q.status
}
