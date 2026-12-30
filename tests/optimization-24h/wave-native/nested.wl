// Two periodic drives have different origins. Their joint period is
// longer than the sensor array, so every pair in a sweep is unique.
program "Nonlinear interference" {tick_rate:90hz}
const N:i32=68023
input first:i32=0
input samples:i32=N
input gain:f32=1.25
input drift:f32=0.5
input rate:f32=0.03125
output phase:f32=0.0
state response:[f32;N]=[0.0;N]
on tick(dt){
  phase+=rate
  let t=phase
  for j in 0..samples {
    let k=first+j
    let x=f32(k%269-134)*0.015625
    let y=f32(j%277-138)*0.0078125
    let a=sin(x*gain+t)
    let b=cos(y*drift-t)
    response[k]=sin(t+a*b)
  }
}
