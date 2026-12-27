// Analytic and sampled footprints in caller-defined coordinates.
// These functions do not depend on texture derivatives at the call site.
use n from "std/noise"
pub struct Footprint {dx:vec2,dy:vec2}
pub fn project(f:Fragment,xAxis:vec3,yAxis:vec3)->Footprint{
  return Footprint{dx:vec2(dot(f.worldDx,xAxis),dot(f.worldDx,yAxis)),
    dy:vec2(dot(f.worldDy,xAxis),dot(f.worldDy,yAxis))}
}
pub fn span(p:Footprint)->vec2{return abs(p.dx)+abs(p.dy)}
fn area(x:f32,duty:f32)->f32{
  return floor(x)*duty+min(fract(x),duty)
}
/// Coverage of stripes centered on integers. duty and pixelWidth in periods.
pub fn stripe(x:f32,duty:f32,pixelWidth:f32)->f32{
  let w=saturate(duty)
  let r=abs(pixelWidth)*0.5
  let a=fract(x)+w*0.5
  if r<0.0001{return if fract(a)<w{1.0}else{0.0}}
  return saturate((area(a+r,w)-area(a-r,w))/(2.0*r))
}
pub fn grid(uv:vec2,duty:vec2,p:Footprint)->f32{
  let w=span(p)
  let x=stripe(uv.x,duty.x,w.x)
  let y=stripe(uv.y,duty.y,w.y)
  return x+y-x*y
}
/// Subpixel centres. Integrate in the two projected directions independently.
pub fn subsample(uv:vec2,p:Footprint,i:i32,j:i32,nx:i32,ny:i32)->vec2{
  return uv+p.dx*((f32(i)+0.5)/f32(max(1,nx))-0.5)+p.dy*((f32(j)+0.5)/f32(max(1,ny))-0.5)
}
pub fn taps(d:vec2,limit:i32)->i32{
  return clamp(i32(ceil(length(d)*3.0)),1,clamp(limit,1,8))
}
/// Returns lit coverage and total glass coverage. Average unresolved cells.
pub fn windows(uv:vec2,p:Footprint,seed:i32,duty:vec2,power:f32,limit:i32)->vec2{
  let size=clamp(duty,vec2(0.0),vec2(1.0))
  let light=saturate(power)
  let mean=vec2(light,1.0)*(size.x*size.y)
  let sx=length(p.dx)
  let sy=length(p.dy)
  let far=smoothstep(1.4,4.0,min(sx,sy))
  if far>=1.0{return mean}
  let nx=taps(p.dx,limit)
  let ny=taps(p.dy,limit)
  var sum=vec2(0.0)
  let tail=abs(p.dx)/f32(nx)+abs(p.dy)/f32(ny)
  for j in 0..ny{
    for i in 0..nx{
      let q=subsample(uv,p,i,j,nx,ny)
      let glass=stripe(q.x-0.5,size.x,tail.x)*stripe(q.y-0.5,size.y,tail.y)
      let v=n.hash3(i32(floor(q.x)),i32(floor(q.y)),seed)
      sum+=vec2(if v<light{glass}else{0.0},glass)
    }
  }
  return mix(sum/f32(nx*ny),mean,far)
}
/// Band-limit procedural fractal noise at a projected pixel width.
pub fn detail(p:vec3,pixelSize:f32,octaves:i32)->f32{
  var weight=0.5
  var scale=1.0
  var value=0.5
  for i in 0..clamp(octaves,0,10){
    let gain=1.0-smoothstep(0.2,0.65,abs(pixelSize)*scale)
    if gain<=0.0{break}
    value+=gain*weight*(n.value3(p*scale)-0.5)
    scale*=2.0
    weight*=0.5
  }
  return value
}
pub fn boxDistance(p:vec3,half:vec3)->f32{
  let d=abs(p)-abs(half)
  return length(max(d,vec3(0.0)))+min(0.0,max(d.x,max(d.y,d.z)))
}
pub fn capsuleDistance(p:vec3,a:vec3,b:vec3,r:f32)->f32{
  let d=b-a
  return length(p-a-d*saturate(dot(p-a,d)/max(1.0e-16,dot(d,d))))-abs(r)
}
pub fn joinDistance(a:f32,b:f32,width:f32)->f32{
  if width<=0.0{return min(a,b)}
  let h=saturate(0.5+0.5*(b-a)/width)
  return mix(b,a,h)-width*h*(1.0-h)
}
/// A circular vortex plus divergence-free noise from a scalar potential.
pub fn curl(uv:vec2,step:f32)->vec2{
  let h=max(0.00001,abs(step))
  let x=vec2(h,0.0)
  let y=vec2(0.0,h)
  return vec2(n.value2(uv+y)-n.value2(uv-y),n.value2(uv-x)-n.value2(uv+x))/(2.0*h)
}
