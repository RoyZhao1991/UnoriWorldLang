// Morph targets are local-space points. SI seconds for paths, force and drag.
// Keeping the trajectory independent of the mesh allows text, scatter plots,
// diagrams and assembled mechanisms to share the same point identities.
use m from "std/motion"
use noise from "std/noise"
use stock from "std/stock"
/// 三次 Hermite 轨迹，给定两端位置与实际速度，bend 在中点给出额外位移。
pub fn track(a:m.Point,b:m.Point,bend:vec3,time:f32,duration:f32)->m.Point{
  if duration<=0.0{return b}
  let t=saturate(time/duration)
  let q=t*(1.0-t)
  let h=t*t*(3.0-2.0*t)
  let delta=b.pos-a.pos
  let pos=a.pos+h*delta+q*duration*((1.0-t)*a.velocity-t*b.velocity)+16.0*q*q*bend
  let velocity=6.0*q*delta/duration+(1.0-t)*(1.0-3.0*t)*a.velocity+t*(3.0*t-2.0)*b.velocity+32.0*q*(1.0-2.0*t)*bend/duration
  return m.Point{pos:pos,velocity:velocity}
}
/// 沿给定弧线聚合，两端速度为零。u 从 0 到 1。
pub fn arc(a:vec3,b:vec3,bend:vec3,u:f32)->vec3{
  let t=saturate(u)
  let q=t*(1.0-t)
  return mix(a,b,t*t*(3.0-2.0*t))+16.0*q*q*bend
}
/// 有界点或刚体的阻尼响应。拉力常数为 N/m，黏性为 N·s/m。
pub fn spring(p:m.Point,anchor:vec3,mass:f32,stiffness:f32,damping:f32,dt:f32)->m.Point{
  if mass<=0.0 || stiffness<0.0 || damping<0.0 || dt<=0.0{return p}
  let v=(p.velocity*mass+(anchor-p.pos)*(stiffness*dt))/(mass+dt*(damping+stiffness*dt))
  return m.Point{pos:p.pos+dt*v,velocity:v}
}
/// 平面碰撞，修正穿透，仅对接近表面的速度施加恢复系数。
pub fn collide(p:m.Point,normal:vec3,plane:f32,elasticity:f32)->m.Point{
  if abs(dot(normal,normal)-1.0)>=0.001{return p}
  let d=dot(normal,p.pos)-plane
  if d>=0.0{return p}
  let impulse=(1.0+saturate(elasticity))*min(0.0,dot(normal,p.velocity))
  return m.Point{pos:p.pos-normal*d,velocity:p.velocity-normal*impulse}
}
/// 涡流、径向吸引或排斥和背景风。有限核避免中心出现奇异加速度。
pub fn field(p:vec3,origin:vec3,spin:vec3,attract:f32,core:f32,wind:vec3)->vec3{
  let d=p-origin
  return wind+(cross(spin,d)-attract*d)/max(core*core+dot(d,d),0.000001)
}
/// 以 seed 生成球面方向。半径乘随机数的立方根可在球体积中均匀发射。
pub fn direction(seed:i32)->vec3{
  let h=2.0*noise.hash(seed)-1.0
  let t=TAU*noise.hash(seed+47291)
  let r=sqrt(max(0.0,1.0-h*h))
  return vec3(r*cos(t),h,r*sin(t))
}
/// 不同采样预算之间的中心分层映射。source 为实例数量，target 为采样数量。
pub fn slot(i:i32,source:i32,target:i32)->i32{
  if source<=0 || target<=0 || i<0 || i>=source{return -1}
  return min(target-1,i32((f32(i)+0.5)*f32(target)/f32(source)))
}
/// 球面爆散后在重力和线性阻力下的自由运动，初始位置、速度均连续。
pub fn flight(p:m.Point,gravity:vec3,drag:f32,age:f32)->m.Point{
  let t=max(0.0,age)
  if drag*t<0.001{return m.Point{pos:p.pos+p.velocity*t+gravity*(0.5*t*t),velocity:p.velocity+gravity*t}}
  let q=exp(-drag*t)
  let a=(1.0-q)/drag
  return m.Point{pos:p.pos+p.velocity*a+gravity*((t-a)/drag),velocity:p.velocity*q+gravity*a}
}

/// 共享发光粒子，tint.xyz 为线性发光强度，w 为不透明度。可与自身网格组合。
pub material Spark blend two_sided {
  surface(f){
    let q=f.uv-vec2(0.5)
    let a=saturate(1.0-4.0*dot(q,q))
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:f.tint.xyz,opacity:f.tint.w*a*a}
  }
}
/// 在世界坐标的两个端点之间画光束。用于轨迹分段、雨线和能量流。
pub part Streak(a:vec3,b:vec3,radius:f32,energy:vec3){
  if radius>0.0 && distance(a,b)>0.00001{
    place stock.Pipe with stock.Lamp at transform(0.5*(a+b),rotation_between(vec3(0.0,1.0,0.0),normalize(b-a)),vec3(radius,0.5*length(b-a),radius)) tint vec4(energy,1.0)
  }
}
/// 在轨迹上绘制周期移动的光脉冲。phase 是可追踪的循环相位。
pub part Signal(a:vec3,b:vec3,bend:vec3,phase:f32,size:f32,energy:vec3,face:quat){
  let t=fract(phase)
  let p=arc(a,b,bend,t)
  let strength=saturate(min(t,1.0-t)*14.0)
  if strength>0.0 && size>0.0{
    mount Streak(arc(a,b,bend,t-0.04),p,size*0.019,energy*strength)
    place stock.Panel with Spark at transform(p,face,vec3(size)) tint vec4(energy,strength)
  }
}
