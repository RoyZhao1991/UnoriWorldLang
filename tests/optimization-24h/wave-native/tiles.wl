// A 317 by 197 sheet of shallow ceramic domes under moving incident light.
// Adjacent rows alternate two glazes with different reflectance.
program "Glazed relief" {tick_rate:75hz}
const N:i32=62449
input first:i32=0
input samples:i32=N
input rate:f32=0.046875
output phase:f32=0.0
state luminance:[f32;N]=[0.0;N]
on tick(dt){
  phase+=rate
  let t=phase
  for j in 0..samples {
    let k=first+j
    let col=k%317
    let row=k/317
    let x=f32(col%19-9)*0.09375
    let y=f32(row%13-6)*0.125
    let slope=sqrt(1.0+x*x+2.0*y*y)
    let glaze=0.56+f32((row/13)%2)*0.24
    luminance[k]=glaze*(0.6+0.4*cos(2.0*slope+x-t))
  }
}
