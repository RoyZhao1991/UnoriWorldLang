// Repeated 23 by 11 transducer patches with a cropped last row.
// Two steering slopes change independently, including during packet updates.
program "Steered patch array" {tick_rate:120hz}
const N:i32=71139
input first:i32=0
input samples:i32=N
input slopeX:f32=1.25
input slopeY:f32=0.5
input rate:f32=0.03125
output phase:f32=0.0
state drive:[f32;N]=[0.0;N]
on tick(dt){
  phase+=rate
  let t=phase
  for j in 0..samples {
    let k=first+j
    let x=f32(k%313%23-11)*0.0625
    let y=f32((k/313)%11-5)*0.125
    drive[k]=sin(x*slopeX+y*slopeY+t)
  }
}
