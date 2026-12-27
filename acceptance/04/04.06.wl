// Delayed local disassembly. IDs in the first column stay anchored.
use c from "std/change"
use stock from "std/stock"
input phase:f32= -1.0
state clock:f32=0.0
state progress:f32=0.0
state points:[vec3;12]=[vec3(0.0);12]
state weights:[f32;12]=[0.0;12]
fn updatePose(t:f32){
  progress=t
  for i in 0..12{
    let rest=vec3(f32(i%4)-1.5,f32(i/4)-1.0,0.0)
    let delay=0.1*f32(i%4)
    let mask=if i%4==0 {0.0} else {1.0}
    let weight=c.local(t,delay,mask)
    let direction=vec3(1.0+0.25*f32(i%4),0.32*rest.y,0.05*f32(i))
    weights[i]=weight
    points[i]=c.piece(rest,rest-vec3(0.35,0.0,0.0),direction,yaw(0.8),weight)
  }
}
on start{updatePose(0.0)}
on tick(dt){
  clock+=dt
  updatePose(if phase<0.0 {0.5-0.5*cos(clock)} else {saturate(phase)})
}
on view(_a){
  camera{eye:vec3(1.0,1.0,8.0),look:vec3(0.9,0.0,0.0)}
  for i in 0..12{
    let t=weights[i]
    let x=transform(points[i],slerp(NO_ROTATION,yaw(0.8),t),vec3(0.38))
    draw stock.Block with stock.Brushed at x tint vec4(0.18+t*0.65,0.56,0.95-t*0.5,1.0)
  }
}
