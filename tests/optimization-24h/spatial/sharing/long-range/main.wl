use law from "coupling.wl"
network field(a:law.Node,b:law.Node,c:law.Node,d:law.Node,e:law.Node,air:law.Bath,inputLoad:f32){
  body a,b,c,d,e
  environment air
  inject a=inputLoad
  probe remote(a,e)
  solve a,b,c,d,e,remote
}
input spread:f32=8.0
input responseFactor:f32=1.0
input drive:f32=1.0
output status:i32=0
output values:vec4=vec4(0.0)
output last:f32=0.0
output gain:f32=0.0
output remoteFlow:f32=0.0
on tick(_dt){
  let a=law.Node{position:vec3(0.0),coupling:1.0}
  let b=law.Node{position:vec3(0.0,4.0,0.0),coupling:2.0}
  let c=law.Node{position:vec3(0.0,0.0,6.0),coupling:0.5}
  let d=law.Node{position:vec3(3.0,2.0,1.0),coupling:1.0}
  let e=law.Node{position:vec3(spread,0.0,0.0),coupling:responseFactor}
  let q=field(a,b,c,d,e,law.Bath{leak:0.25,softness:1.0},drive)
  status=q.status
  values=vec4(q.a,q.b,q.c,q.d)
  last=q.e
  gain=q.remote_info.gain
  remoteFlow=q.remote
}
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}