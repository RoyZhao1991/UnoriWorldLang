use m from "medium.wl"
network supply(a:m.Cell,b:m.Cell,c:m.Cell,d:m.Cell,e:m.Cell,bath:m.Bath,loadValue:f32){
  body a,b,c,d,e
  environment bath
  inject a=loadValue
  probe contact(a,e)
  solve a,b,c,d,e,contact
}
input strength:vec3=vec3(0.25,0.125,0.125)
input film:f32=1.0
input polarity:f32=0.0
input noise:f32=0.0
input weight:f32=1.0
input gap:bool=false
input blocked:bool=false
input trouble:i32= -1
input sentinel:bool=true
input divisor:i32=1
input drive:f32=1.0
output status:i32=0
output potentials:vec4=vec4(0.0)
output last:f32=0.0
output gain:f32=0.0
output current:f32=0.0
fn sampleCell(i:i32,t:i32)->m.Cell{
  return m.Cell{index:i,tag:if i==t {0} else {1}}
}
on tick(_dt){
  if !blocked{
    let bath=m.Bath{strength:strength,film:film,polarity:polarity,noise:noise}
    let pa=sampleCell(0,trouble)
    let pb=m.Cell{index:1,scale:weight,tag:if trouble==1 {0} else {1}}
    let pc=m.Cell{index:2,active:!gap,tag:if trouble==2 {0} else {1}}
    let pd=sampleCell(3,trouble)
    let pe=m.Cell{index:if sentinel {4} else {8},extra:9/divisor}
    let q=supply(pa,pb,pc,pd,pe,bath,drive)
    status=q.status
    potentials=vec4(q.a,q.b,q.c,q.d)
    last=q.e
    gain=q.contact_info.gain
    current=q.contact
  }
}
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}
