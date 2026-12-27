// Three pitches over the poles, eight complete rolls, 0.001 to 10,000 m per unit.
// The camera is the floating origin. Landmarks have independent world addresses.
use p from "std/planet" with {BLOCK:1.0}
use r from "std/rigcam"
use s from "std/stock"
program "06.08 · Transport across poles" {tick_rate:120hz}
const center:p.Address=p.Address{x:240000000,y:-37000000,z:8000000}
state n:i32=0
state attitude:quat=NO_ROTATION
state metres:f32=0.001
state eye:p.Address=p.Address{}
state heading:vec3=vec3(0.0,0.0,-1.0)
state left:vec3=vec3(0.0)
state right:vec3=vec3(0.0)
fn locate(){
  let u=f32(min(n%1440,1440-n%1440))/720.0
  metres=p.units(0.001,10000.0,u)
  eye=p.move(center,heading*(-4.0*metres))
  let viewFrame=p.Frame{anchor:eye,unit:metres}
  left=p.local(viewFrame,p.move(center,vec3(-1.1,0.3,0.68)*metres))
  right=p.local(viewFrame,p.move(center,vec3(1.1,-0.35,-0.68)*metres))
}
on start{locate()}
on tick(_dt){
  n=(n+1)%1440
  let a=TAU*f32(n%480)/480.0
  heading=vec3(0.0,-sin(a),-cos(a))
  attitude=r.transport(attitude,heading,TAU/180.0)
  locate()
}
material Ink display {surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal}}}
fn mark(atPoint:vec3,radius:f32,c:vec3){
  draw s.Panel with Ink at transform(atPoint,attitude,vec3(radius)) tint vec4(c,1.0)
}
on view(_a){
  let front=attitude*vec3(0.0,0.0,-1.0)
  camera{eye:vec3(0.0),look:front,up:attitude*vec3(0.0,1.0,0.0),fov:60deg,near:0.04,range:120.0}
  mark(left,0.22,#ff0000)
  mark(right,0.22,#00ff00)
  mark(p.offset(center,eye)/metres,0.12,#ffffff)
  // Fixed-size rings of markers make the changing physical scale visible.
  for k in 0..9{
    let radius=0.001*pow(10.0,f32(k))
    let projected=radius/metres
    if projected>0.15 && projected<3.5{
      for i in 0..24{
        let t=TAU*f32(i)/24.0
        let point=p.move(center,vec3(cos(t),sin(t),0.0)*radius)
        mark(p.offset(point,eye)/metres+front*6.0,0.056*projected,#2c72c2)
      }
    }
  }
}
