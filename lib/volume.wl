// Metres, seconds, linear colour. One spatial mask can drive both a
// continuous medium and discrete emitters. Size is the full extent.
use noise from "std/noise"
/// 世界空间的盒或椭球。size 是整块区域尺寸。scale 和 edge 用米，density 和 falloff 用每米。
pub struct Region {
  center:vec3, size:vec3, density:f32=0.36, color:vec3=vec3(0.91,0.95,1.0),
  ellipsoid:bool=false, edge:f32=0.6, falloff:f32=0.0,
  scale:f32=1.25, coverage:f32=0.54, variation:f32=1.0,
  wind:vec3=vec3(0.0), seed:i32=0, phase:f32=0.32,
  ambient:f32=0.44, sunlight:f32=0.65, shadows:bool=true, steps:i32=16
}
fn offset(a:Region,t:f32)->vec3{
  return 64.0*vec3(noise.hash(a.seed),noise.hash(a.seed+13),noise.hash(a.seed+43))-a.wind*(t/a.scale)
}
// Sample the same periodic, quantized lattice as the renderer. No readback.
fn corner(x:i32,y:i32,z:i32)->f32{
  return floor(noise.hash3(x&63,y&63,z&63)*256.0)/255.0
}
fn layer(x:i32,y:i32,z:i32,f:vec2)->f32{
  return mix(mix(corner(x,y,z),corner(x+1,y,z),f.x),
             mix(corner(x,y+1,z),corner(x+1,y+1,z),f.x),f.y)
}
fn field(p:vec3)->f32{
  let k=floor(p)
  let f=p-k
  let u=f*f*(vec3(3.0)-2.0*f)
  let x=i32(k.x)
  let y=i32(k.y)
  let z=i32(k.z)
  return mix(layer(x,y,z,u.xy),layer(x,y,z+1,u.xy),u.z)
}
/// 返回 0 到 1 的空间权重。粒子可用它控制生成概率，密度独立控制消光。
pub fn mask(a:Region,p:vec3,t:f32)->f32{
  let h=0.5*a.size
  let r=p-a.center
  let d=h-abs(r)
  if min(d.x,min(d.y,d.z))<=0.0{return 0.0}
  var fade=1.0
  if a.ellipsoid{
    let m=1.0-length(r/h)
    if m<=0.0{return 0.0}
    let radius=min(h.x,min(h.y,h.z))
    if a.edge>0.0{fade=smoothstep(0.0,min(radius,a.edge),m*radius)}
  }else if a.edge>0.0{
    let s=d/min(h,vec3(a.edge))
    fade=smoothstep(0.0,1.0,s.x)*smoothstep(0.0,1.0,s.y)*smoothstep(0.0,1.0,s.z)
  }
  let base=fade*exp(-a.falloff*(r.y+h.y))
  if a.variation<=0.0{return base}
  let q=r/a.scale+offset(a,t)
  // Orthonormal change of basis suppresses grid-aligned ridges. Two
  // higher frequencies also displace the low one without extra lookups.
  let u=q-vec3(dot(q,vec3(2.0/3.0)))
  let detail=field(q.zxy*2.83+vec3(5.3))-0.5
  let fine=field(u.yzx*6.57+vec3(17.2))-0.5
  let n=0.5+0.55*(field(u+vec3(detail,-fine,detail+fine)*0.39)-0.5)+0.29*detail+0.16*fine
  return base*mix(1.0,smoothstep(0.88,1.12,n+1.24*a.coverage-0.12),a.variation)
}
/// 固定索引的采样点在区域内随风循环。再用 mask 控制发射概率或可见度。
pub fn candidate(a:Region,index:i32,t:f32)->vec3{
  let k=a.seed+index*3
  let u=vec3(noise.hash(k),noise.hash(k+1),noise.hash(k+2))
  return a.center+(fract(u+a.wind*t/a.size)-vec3(0.5))*a.size
}
/// 物理长度上的消光系数（每米）。用于采样、布点与验证。
pub fn density(a:Region,p:vec3,t:f32)->f32{return a.density*mask(a,p,t)}
@eff(draw) fn validate(a:Region){
  require(min(a.size.x,min(a.size.y,a.size.z))>0.0,"volume size must be positive")
  require(a.scale>0.0 && a.edge>=0.0 && a.falloff>=0.0 && a.density>=0.0,"volume needs positive scale and nonnegative edge, falloff and density")
  require(a.coverage>=0.0 && a.coverage<=1.0 && a.variation>=0.0 && a.variation<=1.0,"volume coverage and variation must be in 0..1")
  require(abs(a.phase)<=0.95 && a.ambient>=0.0 && a.sunlight>=0.0,"volume needs phase in -0.95..0.95 and nonnegative lighting")
  require(a.steps>=1,"volume steps must be positive")
}
/// 在 on view 调用。传入模拟时钟，暂停时雾与其他物体同步停止。
pub fn render(a:Region,t:f32){
  validate(a)
  if a.density<=0.0{return}
  let scroll=if a.variation>0.0{offset(a,t)}else{vec3(0.0)}
  emit_volume(vec4(a.center,a.density),vec4(a.size*0.5,a.edge),vec4(max(vec3(0.0),a.color),a.falloff),
    vec4(scroll,1.0/a.scale),vec4(a.coverage,a.variation,a.phase,if a.ellipsoid{1.0}else{0.0}),
    vec4(a.ambient,a.sunlight,if a.shadows{1.0}else{0.0},f32(a.steps)))
}
