use law from "plate.wl"
network plate(a:law.Cell,b:law.Cell,c:law.Cell,d:law.Cell,e:law.Cell,env:law.Bath,drive:f32){
  body a,b,c,d,e
  environment env
  inject a=drive
  probe pair(a,e)
  solve a,b,c,d,e,pair
}
input k:vec3=vec3(0.5,0.125,0.25)
input width:vec3=vec3(1.0,0.5,2.0)
input film:f32=1.0
input selector:f32=0.0
input padding:f32=0.0
input joint:i32=1
input surface:i32=1
input tag:i32=1
input drive:f32=1.0
input enabled:bool=true
input churn:bool=false
output status:i32=0
output positions:vec4=vec4(0.0)
output last:f32=0.0
output gain:f32=0.0
output flux:f32=0.0
state phase:f32=1.0
on tick(_dt){
  if enabled{
    phase= -phase
    let air=law.Bath{k:k,width:width,film:if churn {film+phase*0.125} else {film},sign:selector,padding:padding,joint:joint,surface:surface}
    let q=plate(law.Cell{index:0,tag:tag},law.Cell{index:1},law.Cell{index:2},law.Cell{index:3},law.Cell{index:4},air,drive*phase)
    status=q.status
    positions=vec4(q.a,q.b,q.c,q.d)
    last=q.e
    gain=q.pair_info.gain
    flux=q.pair
  }
}
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}
