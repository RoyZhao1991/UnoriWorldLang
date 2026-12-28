// Two independent stripes per lane, sharing the same input state.
// The storage target exposes only the previous frame until dispatch completes.
use c from "std/contact"
use heat from "std/solid"
use rules from "std/rules"

network pair(a:heat.Cell,b:heat.Cell,room:heat.Bath,h:f32,q:f32,control:rules.Choice){
  body a,b
  environment room
  advance h
  inject a=q
  override (b,a)=control
  probe through(a,b)
  solve a,b,through
}
const N:i32=67
fn evolve(i:i32,step:i32,prior:vec4)->vec4{
  let j=i%N
  let stage=(j+step)%7
  let base=if j==0 {1048576.0} else {f32(j%8)*4.0}
  let old=if step==0 {vec4(base,base,0.0,0.0)} else {prior}
  let gap=if stage==2 || stage==3 {0.03125} else {0.0}
  let q=if step%11<7 {f32(1+j%5)} else {0.0}
  let angle=if stage==1 || stage==4 {0.78539816339} else {0.0}
  let key=if stage==4 {rules.disable()} else {rules.inherit()}
  let low=c.Box{center:vec3(0.0,-0.5,0.0),half:vec3(0.5)}
  let high=c.Box{center:vec3(0.0,0.5+gap,0.0),half:vec3(0.5),rot:yaw(angle)}
  let a=heat.Cell{box:low,k:2.0,capacity:1.0,previous:old.x,carry:old.z}
  let b=heat.Cell{box:high,k:4.0,capacity:2.0,previous:old.y,carry:old.w}
  let r=pair(a,b,heat.Bath{temperature:base,film:0.125,contact:0.125},0.015625,q,key)
  if i<N{return vec4(r.a,r.b,r.a_carry,r.b_carry)}
  return vec4(r.through,r.through_info.area,r.residual,f32(r.status))
}
storage memory:[vec4;134]
compute propagate(i,step,_dt) tick -> memory {return evolve(i,step,memory[i%N])}

input lane:i32=0
input sample:i32=0
input prior:vec4=vec4(0.0)
output values:vec4=vec4(0.0)
output diagnostic:vec4=vec4(0.0)
on tick(dt){
  values=evolve(lane,sample,prior)
  diagnostic=evolve(lane+N,sample,prior)
}
