// Linear shallow water on a staggered grid. Heights at cell centres,
// depth-integrated fluxes at the positive X and Y faces. SI units.
// The caller owns grid resolution, forcing, boundaries and fixed clock.
pub struct Step {
  travel:f32, pressure:f32, drag:f32, decay:f32, scale:f32
}
pub fn substeps(dt:f32,spacing:f32,depth:f32)->i32 {
  return max(1,i32(ceil(dt*sqrt(9.81*max(depth,0.0))*1.5/max(0.000001,spacing))))
}
pub fn step(dt:f32,spacing:f32,depth:f32,damping:f32)->Step {
  let travel=dt/spacing
  return Step{travel:travel,pressure:9.81*depth*travel,drag:exp(-dt*max(0.0,damping)),decay:exp(-1.8*dt),scale:0.5/spacing}
}
pub fn flux(s:Step,q:vec2,h:f32,neighbours:vec2)->vec2 {
  return (q+(vec2(h)-neighbours)*s.pressure)*s.drag
}
pub fn surface(s:Step,h:f32,outgoing:vec2,incoming:vec2)->f32 {
  let d=outgoing-incoming
  return h-(d.x+d.y)*s.travel
}
// Pack four samples once per cell. Both shader stages see the same state.
pub fn encode(s:Step,h:f32,minus:vec2,plus:vec2,foam:f32)->vec4 {
  let dh=(plus-minus)*s.scale
  let crest=smoothstep(0.20,0.78,dot(dh,dh))
  return vec4(h,dh,max(foam*s.decay,crest))
}
// Compact radial pressure pulse. Displacing flux instead of adding height
// preserves volume even when the source is clipped at a reflecting wall.
pub fn impulse(relative:vec2,kick:f32,drift:vec2)->vec2 {
  let w=max(0.0,1.0-dot(relative,relative))
  return (relative*kick+drift)*(w*w)
}
pub fn normal(cell:vec4)->vec3 {return normalize(vec3(-cell.y,1.0,-cell.z))}

/// 回落微滴团。anchor 跟随自由表面，radius 单位米，age 为归一化雾龄。
pub struct Mist {
  anchor:vec3, radius:f32, age:f32, strength:f32,
  elapsed:f32=0.0, lift:f32=0.0, seed:f32=0.0
}
/// 重力下的二次飞滴高度，单位米。返回水面后不再产生新的冲量。
pub fn reboundHeight(lift:f32,elapsed:f32)->f32{
  return max(0.0,max(0.0,elapsed)*(lift-4.905*elapsed))
}
