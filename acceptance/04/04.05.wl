// Positions stay in source order. The compiled relation carries exact IDs
// and copy counts. Accumulate mass with compensated summation on the CPU.
use stock from "std/stock"
use s from "std/sampling"
const A:i32=65536
const B:i32=39977
const pts:[vec4;A]=sample_mesh(stock.Block,"surface")
const dst:[vec4;B]=sample_mesh(stock.Pipe,"surface")
const pairs:[vec4;A]=match_samples(pts,dst)
state bad:i32=0
state mass:vec3=vec3(0.0)
state covered:i32=0
state visits:[i32;B]=[0;B]
on start{
  var carry=vec3(0.0)
  for i in 0..A{
    let p=pairs[i]
    let l=s.decode(p)
    if l.source!=i || l.sourceCopies!=1{bad+=1}
    visits[l.target]+=1
    let inc=vec3(s.mass(p,A,B,0.0),s.mass(p,A,B,0.5),s.mass(p,A,B,1.0))-carry
    let sum=mass+inc
    carry=(sum-mass)-inc
    mass=sum
  }
  for i in 0..B{if visits[i]>0{covered+=1}}
  for i in 0..A{
    let l=s.decode(pairs[i])
    if visits[l.target]!=l.targetCopies{bad+=1}
  }
}
on view(_a){
  camera{eye:vec3(1.0,2.0,5.0),look:vec3(0.0)}
  let t=0.5-0.5*cos(now())
  for j in 0..1024{
    let l=s.decode(pairs[j*64])
    let x=s.path(pts[l.source].xyz,dst[l.target].xyz,vec3(0.0),t)
    draw stock.Block with stock.Lamp at transform(x,NO_ROTATION,vec3(0.015)) tint vec4(0.46,0.91,0.85,1.0)
  }
}
