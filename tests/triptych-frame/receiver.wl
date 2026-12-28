// World-space image of a collimated beam through the moving Cobalt pane.
// The host selects a linear slice of the receiver and its exact f32 phase.
// No roots, masks, candidate seeds or intensities are supplied by the host.
use optical from "../equation/cobalt.wl"
program "折射能量 / Cobalt" {tick_rate:60hz}
universe {adaptive:false}
const N:i32=1920*201
const STRIDE:i32=7
input grid:vec4=vec4(1920.0,1080.0,31.0,0.0)
input phase:f32=0.0
storage timeValue:[f32;1] from phase
storage lattice:[vec4;1] from grid
storage points:[vec4;N]
storage paths:[vec4;N*STRIDE]
storage light:[vec4;N]
compute plane(i) frame -> points{
  let g=lattice[0]
  let w=i32(g.x)
  let n=i+i32(g.w)
  let p=vec2(f32(2*(n%w)+1-w),g.y-1.0-2.0*(g.z+f32(n/w)))
  let step=1080.0/g.y
  return vec4(p*(step*0.00064849853515625),p*(step*4.937458602779013e-9))
}
compute passLight frame -> paths = inverse(optical.project,points,
  [-1.92,0.72,-0.29,0.29],[330,73],phase)
compute gather(i) frame -> light{
  let p=points[i]
  let head=paths[i*STRIDE]
  if head.y>0.0 || head.x<1.0{return vec4(0.0,0.0,0.0,-1.0)}
  var sum=vec3(0.0)
  for j in 0..i32(head.x){
    sum+=optical.power(p.xy+p.zw,paths[i*STRIDE+1+j],timeValue[0])
  }
  return vec4(sum,head.x)
}
on view(_a){camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}}
