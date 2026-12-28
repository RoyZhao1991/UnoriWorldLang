use law from "./law.wl"
// Cobalt pane in the Triptych optical test. Air / glass / air with
// index 1.5, four units between the exit plane and the receiver.
// base is the flat exit relative to the wave origin. q is an offset
// from that exit. light is the incident unit vector's xy component.
program "Refracted rays" { tick_rate:60hz }
input flatBase:vec2=vec2(0.0)
input incident:vec2=vec2(-0.6,0.0)
input elapsed:f32=0.0
input slopeFraction:vec2=vec2(0.0)
input epsilon:f32=0.00000001
output initialPoint:vec2=vec2(0.0)
output resultPoint:vec2=vec2(0.0)
output errorVector:vec2=vec2(0.0)
output determinant:f32=0.0
output code:i32=0
output steps:i32=0
output valueAtPoint:vec2=vec2(0.0)
output columnX:vec2=vec2(0.0)
output columnY:vec2=vec2(0.0)

// Linearize Snell propagation in the two surface slopes at a flat
// interface. The centre sample predicts q=0. The others sample the
// known slope envelope without using a solved path or its derivative.
fn predict(s:vec2,l:vec2)->vec2{
  let m=s*vec2(0.01184,0.01312)
  let k=dot(l,l)
  let f=sqrt(1.0-k)
  let b= -1.25/(sqrt(2.25-k)+f)
  return (-4.0*b/f)*(m+l*(dot(l,m)/(f*f)))
}

on tick(_dt){
  let guess=predict(slopeFraction,incident)
  let r=law.refract_solve(guess,epsilon,flatBase,incident,elapsed)
  let check=law.refract_eval(r.point,flatBase,incident,elapsed)
  initialPoint=guess
  resultPoint=r.point
  errorVector=r.residual
  determinant=r.det
  code=r.status
  steps=r.iterations
  valueAtPoint=check.value
  columnX=check.dx
  columnY=check.dy
}
on view(_a){camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0)}}
