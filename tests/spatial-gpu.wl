// Same two experiments are evaluated on the CPU and on the GPU.
// The extra stripes expose provenance and residuals for readback.
use field from "std/thermal"
use policy from "std/rules"
use light from "std/fermat"
const LANES:i32=67

network junction(a:field.Cell,b:field.Cell,air:field.Bath,q:f32,
                 local:policy.Choice,edit:policy.Choice){
  body a,b
  environment air
  inject a=q
  rule (a,b)=local
  override (b,a)=edit
  probe seam(a,b)
  probe ambient(a,air)
  solve a,b,seam,ambient
}

fn rotateAxes(p:vec3,axis:i32)->vec3{
  if axis==1{return p.zxy}
  if axis==2{return p.yzx}
  return p
}

fn thermal(i:i32,frame:i32)->vec4{
  let lane=i%LANES
  let pose=if lane<7||lane==55{lane%2}else{(lane+frame*3)%10}
  let axis=(lane+frame)%3
  let offset=f32((frame+lane)%4)*0.125
  var p=vec3(1.0,offset,if pose==1{0.5}else{0.0})
  if pose==2{p.x=1.125}
  if pose==3{p=vec3(1.0)}
  if pose==4{p=vec3(1.0,1.0,0.0)}
  if pose==5{p.x=0.875}
  if pose==6{p=vec3(0.125,0.0,0.125)}
  let k=if pose==9{-1.0}else{f32(1+(lane+frame*5)%8)*0.5}
  let a=field.Cell{lo:vec3(0.0),hi:vec3(1.0),k:2.0}
  let b=field.Cell{lo:rotateAxes(p,axis),hi:rotateAxes(p+vec3(0.5,1.0,0.75),axis),k:k}
  let contact=if pose==7{-1.0}else{f32(lane%2)*0.125}
  let film=if pose==8{0.0}else{f32(2+lane%3)}
  // At 2^24, neither temperature can retain this lane's sub-unit
  // rise. After two unresolved samples return to the original bath.
  let bias=if lane==55&&(frame==2||frame==3){16777216.0}else{16.0}
  let air=field.Bath{temperature:bias,film:film,contact:contact}
  var local=policy.inherit()
  if frame>=1&&frame<=4{local=policy.multiply(0.75)}
  var edit=policy.inherit()
  if frame==2{edit=policy.disable()}
  if frame==3{edit=policy.replace(1.25)}
  let r=junction(a,b,air,f32(6+lane%11),local,edit)
  let m=r.seam_info
  if i<LANES{return vec4(r.a,r.b,r.seam,f32(r.status))}
  if i<2*LANES{return vec4(f32(m.kind),f32(m.law),f32(m.source),m.area)}
  return vec4(m.automatic,m.gain,r.ambient,r.residual)
}

network through(u:vec2,v:vec2,n:f32,h:f32) -> vec2 {
  fixed origin=u
  fixed target=v
  node entry,exit
  potential first(origin,entry)=light.path2(1.0,0.75)
  potential middle(exit,entry)=light.path2(n,h)
  potential last(exit,target)=light.path2(1.375,0.875)
  solve entry,exit,middle
}

fn optical(i:i32,frame:i32)->vec4{
  let j=i%LANES+frame*19
  let start=vec2(f32(j%5-2),f32(j%7-3))*0.125
  let delta=vec2(f32(j%13-6),f32(j%11-5))*0.375
  let n=if j%17==0{-1.0}else{f32(9+j%7)*0.125}
  let h=if j%17==1{0.0}else{f32(3+j%6)*0.125}
  let r=through(start,start+delta,n,h)
  if i<LANES{return vec4(r.entry,r.exit)}
  return vec4(r.middle,r.residual,f32(r.status))
}

input sampleIndex:i32=0
input sampleFrame:i32=0
output heatCPU:vec4=vec4(0.0)
output rayCPU:vec4=vec4(0.0)
on tick(dt){
  heatCPU=thermal(sampleIndex,sampleFrame)
  rayCPU=optical(sampleIndex,sampleFrame)
}

storage heat:[vec4;201]
compute conduct(i,step,_dt) tick -> heat {return thermal(i,step)}
storage rays:[vec4;134]
compute trace(i,step,_dt) tick -> rays {return optical(i,step)}
