// Profile functions. One cycle is a turn. Use spans(N,1) for N sharp sides.
pub fn wave(t:f32)->f32 { return sin(t*TAU) }
pub fn zigzag(t:f32)->f32 { return 1.0-4.0*abs(fract(t)-0.5) }
pub fn point(t:f32)->vec2 { return vec2(sin(TAU*t),cos(TAU*t)) }
pub fn polygon(t:f32,sides:i32)->vec2 {
  let n=f32(max(3,sides))
  let x=t*n
  return mix(point(floor(x)/n),point((floor(x)+1.0)/n),fract(x))
}
pub fn star(t:f32,tips:i32,inner:f32)->vec2 {
  let n=f32(max(2,tips)*2)
  let x=t*n
  let a=floor(x)
  let r=if i32(a)%2==0 { 1.0 } else { inner }
  return mix(point(a/n)*r,point((a+1.0)/n)*(1.0+inner-r),fract(x))
}
pub fn lathe(u:f32,y:f32,r:f32)->vec3 {
  let p=point(u)*r
  return vec3(p.x,y,p.y)
}
