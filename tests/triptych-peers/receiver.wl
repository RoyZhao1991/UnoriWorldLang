// Full Cobalt receiver. The four equal row-major ranges keep each
// six-slot hit buffer under 64 MiB even for the native 4K band.
use optical from "../equation/cobalt.wl"
program "Cobalt receiver" {tick_rate:60hz}
universe {adaptive:false,budgetMB:768}
cinema {curve:"reinhard"}
const W:i32=1920
const H:i32=201
const FIRST:i32=31
const N:i32=W*H/4
const STRIDE:i32=7
input phase:f32=0.0
storage timeValue:[f32;1] from phase
storage pointA:[vec4;N]
storage pointB:[vec4;N]
storage pointC:[vec4;N]
storage pointD:[vec4;N]
storage hitA:[vec4;N*STRIDE]
storage hitB:[vec4;N*STRIDE]
storage hitC:[vec4;N*STRIDE]
storage hitD:[vec4;N*STRIDE]
storage lightA:[vec4;N]
storage lightB:[vec4;N]
storage lightC:[vec4;N]
storage lightD:[vec4;N]
fn point(i:i32)->vec4{
  let q=vec2(f32(2*(i%W)+1-W),f32(W*9/16-2*FIRST-1-2*(i/W)))
  let scale=1920.0/f32(W)
  return vec4(q*(0.00064849853515625*scale),q*(4.937458602779013e-9*scale))
}
compute planeA(i) start -> pointA {return point(i)}
compute planeB(i) start -> pointB {return point(i+N)}
compute planeC(i) start -> pointC {return point(i+2*N)}
compute planeD(i) start -> pointD {return point(i+3*N)}
compute solveA frame -> hitA = inverse(optical.project,pointA,
  [-1.92,0.72,-0.29,0.29],[330,73],phase)
compute solveB frame -> hitB = inverse(optical.project,pointB,
  [-1.92,0.72,-0.29,0.29],[330,73],phase)
compute solveC frame -> hitC = inverse(optical.project,pointC,
  [-1.92,0.72,-0.29,0.29],[330,73],phase)
compute solveD frame -> hitD = inverse(optical.project,pointD,
  [-1.92,0.72,-0.29,0.29],[330,73],phase)
compute sumA(i) frame -> lightA{
  let p=pointA[i]
  let head=hitA[i*STRIDE]
  if head.y>0.0 || head.x<1.0{return vec4(6.0,0.0,4.0,-1.0)}
  var sum=vec3(0.0)
  for j in 0..i32(head.x){sum+=optical.power(p.xy+p.zw,hitA[i*STRIDE+1+j],timeValue[0])}
  return vec4(sum,head.x)
}
compute sumB(i) frame -> lightB{
  let p=pointB[i]
  let head=hitB[i*STRIDE]
  if head.y>0.0 || head.x<1.0{return vec4(6.0,0.0,4.0,-1.0)}
  var sum=vec3(0.0)
  for j in 0..i32(head.x){sum+=optical.power(p.xy+p.zw,hitB[i*STRIDE+1+j],timeValue[0])}
  return vec4(sum,head.x)
}
compute sumC(i) frame -> lightC{
  let p=pointC[i]
  let head=hitC[i*STRIDE]
  if head.y>0.0 || head.x<1.0{return vec4(6.0,0.0,4.0,-1.0)}
  var sum=vec3(0.0)
  for j in 0..i32(head.x){sum+=optical.power(p.xy+p.zw,hitC[i*STRIDE+1+j],timeValue[0])}
  return vec4(sum,head.x)
}
compute sumD(i) frame -> lightD{
  let p=pointD[i]
  let head=hitD[i*STRIDE]
  if head.y>0.0 || head.x<1.0{return vec4(6.0,0.0,4.0,-1.0)}
  var sum=vec3(0.0)
  for j in 0..i32(head.x){sum+=optical.power(p.xy+p.zw,hitD[i*STRIDE+1+j],timeValue[0])}
  return vec4(sum,head.x)
}
sky(d){
  let uv=vec2(f32(W),f32(H))*0.5+vec2(d.x,-d.y)*(f32(H)/abs(d.z))
  let i=clamp(i32(uv.x),0,W-1)+W*clamp(i32(uv.y),0,H-1)
  if i<N{return lightA[i].xyz}
  if i<2*N{return lightB[i-N].xyz}
  if i<3*N{return lightC[i-2*N].xyz}
  return lightD[i-3*N].xyz
}
on view(_a){
  camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0),fov:0.927295218}
  grade{exposure:1.0,vignette:0.0,bloom:0.0,saturation:1.0}
}
