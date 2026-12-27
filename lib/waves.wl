// Deep-water gravity and capillary waves. Positions, periods and wind direction live in
// the caller's tangent plane. The returned displacement is (u, up, v).
use noise from "std/noise"
fn direction(w:vec2)->vec2 { return if dot(w,w)<0.0000001{vec2(1.0,0.0)}else{normalize(w)} }
pub fn gerstner(p:vec2,t:f32,dir:vec2,length_:f32,steep:f32,phase:f32)->vec3 {
  let k=TAU/max(0.001,length_)
  let axis=direction(dir)
  let a=k*dot(axis,p)-sqrt(9.81*k)*t+phase
  let lateral=axis*cos(a)
  return vec3(lateral.x,sin(a),lateral.y)*(steep/k)
}
// Sum of the amplitudes of swell(), including its minimum wavelengths.
pub fn amplitude(period:f32,steep:f32)->f32{
  let bands=max(vec3(0.001),vec3(1.0,0.57,0.32)*period)
  return abs(steep)*dot(bands,vec3(1.0,0.74,0.48))*(1.00001/TAU)
}
// Geometric part of the spectrum. Keep mesh edges in the same frame.
pub fn swell(p:vec2,t:f32,wind:vec2,period:f32,steep:f32)->vec3 {
  let u=direction(wind)
  let v=vec2(-u.y,u.x)
  return gerstner(p,t,u,period,steep,0.0)
    +gerstner(p,t,u*0.8+v*0.6,period*0.57,steep*0.74,1.7)
    +gerstner(p,t,u*0.6-v*0.8,period*0.32,steep*0.48,4.1)
}
// Analytic footprint in the wind frame. A long pixel at grazing incidence
// can still resolve capillary waves running across its short axis.
struct Footprint { xx:f32, xy:f32, yy:f32 }
fn metric(dx:vec2,dy:vec2)->Footprint {
  return Footprint{xx:dx.x*dx.x+dy.x*dy.x,xy:2.0*(dx.x*dx.y+dy.x*dy.y),yy:dx.y*dx.y+dy.y*dy.y}
}
fn frame(p:vec2,u:vec2)->vec2{return vec2(dot(p,u),p.y*u.x-p.x*u.y)}
// Two centred quadrature components from one 24-bit lattice hash.
fn axes(key:i32)->vec2 {
  let h=noise.hash(key)*4096.0
  return vec2(floor(h)/4096.0,fract(h))-vec2(0.49987793)
}
// At most three corners have nonzero weights. Variance normalization avoids
// dim cells at the junctions and leaves first derivatives continuous.
fn field(q:vec2)->vec2 {
  let i=floor(q+vec2((q.x+q.y)*0.366025404))
  let p=q-i+vec2((i.x+i.y)*0.211324865)
  let right=p.x>p.y
  let b=if right {vec2(1.0,0.0)} else {vec2(0.0,1.0)}
  let r=p-b+vec2(0.211324865)
  let s=p-vec2(0.577350269)
  let w=max(vec3(0.0),vec3(0.5)-vec3(dot(p,p),dot(r,r),dot(s,s)))
  let l=normalize(w*w*(vec3(1.5)-2.0*w))
  // The three keys share the integer origin of std/noise.hash2.
  let origin=i32(i.x)*1619+i32(i.y)*31337
  let delta=if right {1619} else {31337}
  return axes(origin)*l.x+axes(origin+delta)*l.y+axes(origin+32956)*l.z
}
// Deep-water gravity-capillary dispersion. The envelope travels at dω/dk,
// including the faster capillary branch at centimetre wavelengths.
fn packet(q:vec2,t:f32,m:Footprint,axis:vec2,k:f32,width:f32,slope:f32,offset:vec2)->vec3 {
  // Preserve the previous variance per axis. Both hash components have
  // variance ~1/12, so the amplitude factor is sqrt(24 * 0.17435).
  let energy=0.17435*slope*slope
  let along=axis.x*axis.x*m.xx+axis.x*axis.y*m.xy+axis.y*axis.y*m.yy
  let across=max(0.0,m.xx+m.yy-along)
  let footprint=(along+across*width*width)*k*k
  // Filter amplitude and move the missing squared amplitude to the lobe.
  let fade=saturate((1.0-footprint*0.066)/(1.0+footprint*0.05))
  if fade==0.0{return vec3(0.0,0.0,energy)}
  let capillary=0.000073*k*k
  let accel=9.81+capillary
  let travel=t*sqrt(accel*k)
  let group=travel*(0.5+capillary/accel)
  let phase=frame(q,axis)*k
  let envelope=field((phase-vec2(group,0.0))*vec2(0.205,0.30*width)+offset)
  let a=phase.x-travel
  let d=frame(envelope,vec2(cos(a),sin(a)))*vec2(1.0,width)
  let grad=axis*d.x+vec2(-axis.y,axis.x)*d.y
  return vec3(grad*(fade*slope*2.04558/sqrt(1.0+width*width)),energy*(1.0-fade*fade))
}
struct Sample { detail:vec3, focus:vec2 }
fn resolve(p:vec2,t:f32,u:vec2,period:f32,steep:f32,m:Footprint,shift:vec2,local:vec2)->Sample {
  let q=frame(p,u)
  let r=max(0.001,period)
  let freq=TAU/r
  let k=vec3(1.0,1.0/0.57,1.0/0.32)*freq
  let x=vec3(1.0,0.8,0.6)
  let y=vec3(0.0,0.6,-0.8)
  let a=(q.x*x+q.y*y)*k-t*sqrt(k*9.81)+vec3(0.0,1.7,4.1)
  let w=vec3(1.0,0.74,0.48)*steep
  let visible=saturate(vec3(1.0)-k*k*(x*x*m.xx+x*y*m.xy+y*y*m.yy)*0.10132118)
  let weight=w*visible
  let hs=weight*cos(a)
  let slope=vec2(dot(hs,x),dot(hs,y))
  // Crest steering in metres. Keep the shortest waves independent of
  // filtered detail so their phase does not swim with the camera.
  // Relative elevation uses the same three amplitudes as swell().
  // Signed, bounded modulation changes *power*, including subpixel power.
  // When the carrier is unresolved its mean transfer is one.
  let height=dot(visible*sin(a),vec3(1.0,0.4218,0.1536))*(1.0/1.5754)
  let crest=clamp(height+local.x,-1.0,1.0)
  let gain=sqrt(vec3(1.0)+local.y*vec3(0.19,0.86,1.3)-crest*vec3(0.24,0.65,0.91))
  let patch=q+frame(shift,u)
  let adv=patch+slope*(r*0.12)
  let broad=packet(adv,t,m,vec2(0.95106,-0.30902),freq*9.35,0.48,steep*gain.x,vec2(2.35,5.61))
  let drift=adv+broad.xy*(r*0.05)
  let ripple=packet(drift,t,m,vec2(0.573576,0.819152),freq*32.0,0.49,steep*0.88*gain.y,vec2(6.15,1.13))
  let fine=packet(patch-slope*(r*0.044),t,m,vec2(0.882948,-0.469472),max(freq*118.0,TAU/0.022),0.54,steep*0.71*gain.z,vec2(3.52,9.26))
  let h=broad+ripple+fine
  let s=slope+h.xy
  let lens=slope+broad.xy*0.72
  let v=vec2(-u.y,u.x)
  return Sample{detail:vec3(u*s.x+v*s.y,h.z+max(0.0,dot(w,w)-dot(weight,weight))*0.25),focus:u*lens.x+v*lens.y}
}
pub fn spectrum(p:vec2,t:f32,wind:vec2,period:f32,steep:f32,span:f32)->vec3 {
  let m=Footprint{xx:span*span,xy:0.0,yy:span*span}
  return resolve(p,t,direction(wind),period,steep,m,vec2(0.0),vec2(0.0)).detail
}
pub fn interfaceXZ(f:Fragment,wind:vec2,period:f32,steep:f32,rough:f32)->Medium {
  return disturbedXZ(f,wind,period,steep,rough,vec2(0.0))
}
/// 位移以米计。只平移小尺度波包，保留与网格共用的大波相位。
pub fn disturbedXZ(f:Fragment,wind:vec2,period:f32,steep:f32,rough:f32,shift:vec2)->Medium {
  return layeredXZ(f,wind,period,steep,rough,shift,vec2(0.0))
}
/// local.x 为相对波高（−1 至 1），local.y 为破碎扰动强度（0 至 1）。只影响短波。
pub fn layeredXZ(f:Fragment,wind:vec2,period:f32,steep:f32,rough:f32,shift:vec2,local:vec2)->Medium {
  let u=direction(wind)
  var m=metric(frame(f.worldDx.xz,u),frame(f.worldDy.xz,u))
  if m.xx+m.yy==0.0{m=Footprint{xx:f.pixelSpan*f.pixelSpan,xy:0.0,yy:f.pixelSpan*f.pixelSpan}}
  let q=resolve(f.world.xz,f.time,u,period,steep,m,shift,vec2(local.x,saturate(local.y)))
  let s=q.detail
  return Medium{focus_normal:normalize(vec3(-q.focus.x,1.0,-q.focus.y)),normal:normalize(vec3(-s.x,1.0,-s.y)),rough:rough,slope_variance:s.z}
}
// A centred unit tile. Supply the maximum displacement in local units.
pub fn tile(n:i32,pad:f32) {
  for j in 0..n+1 {for i in 0..n+1 {
    let uv=vec2(f32(i),f32(j))/f32(n)
    vert_full(vec3(uv.x-0.5,0.0,uv.y-0.5),vec3(0.0,1.0,0.0),uv)
  }}
  for j in 0..n {for i in 0..n {
    let a=j*(n+1)+i
    quad(a,a+n+1,a+n+2,a+1)
  }}
  seal()
  displaced(pad,pad)
}

// Dense local patch and a progressively coarser skirt, connected at
// shared vertices. UV spans the simulated patch and extrapolates outside.
fn coord(k:i32,n:i32,border:i32,gain:f32)->f32{
  let edge=max(-k,k-n)
  if edge<=0{return f32(k)/f32(n)}
  return 0.5+sign(f32(k))*0.5*pow(max(1.0,gain),f32(edge)/f32(border))
}
pub fn patchXZ(size:vec2,nx:i32,nz:i32,border:i32,gain:f32,pad:f32){
  require(nx>0 && nz>0 && border>0 && gain>1.0,"patchXZ needs positive grid and an outer scale above one")
  let w=nx+2*border+1
  for j in 0..nz+2*border+1{for i in 0..w{
    let uv=vec2(coord(i-border,nx,border,gain),coord(j-border,nz,border,gain))
    let p=(uv-vec2(0.5))*size
    vert_full(vec3(p.x,0.0,p.y),vec3(0.0,1.0,0.0),uv)
    if i>0 && j>0{let k=i+j*w;quad(k-w-1,k-1,k,k-w)}
  }}
  seal()
  displaced(pad,pad)
}
pub fn envelope(uv:vec2,fade:f32)->f32{
  let a=min(uv,vec2(1.0)-uv)
  return smoothstep(0.0,max(fade,0.0001),min(a.x,a.y))
}
pub fn coupled(m:Medium,cell:vec4)->Medium {
  var result=m
  let slope=vec3(-cell.y,0.0,-cell.z)
  result.normal=normalize(m.normal+slope)
  result.focus_normal=normalize(m.focus_normal+slope+vec3(0.0,0.00001,0.0))
  result.foam=saturate(m.foam+cell.w)
  return result
}
