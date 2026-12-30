// A periodic acoustic drive with a travelling fundamental and third partial.
program "Harmonic drive" {tick_rate:90hz}
const N:i32=100403
input first:i32=0
input samples:i32=N
input rate:f32=0.03125
output phase:f32=0.0
state amplitude:[f32;N]=[0.0;N]
on tick(dt){
  phase+=rate
  let t=phase
  for j in 0..samples {
    let k=first+j
    let angle=f32(k%251)*(6.2831853/251.0)
    amplitude[k]=0.75*sin(angle-t)+0.125*cos(3.0*angle+2.0*t)
  }
}
