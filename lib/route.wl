// XZ world plane. A model looking along its local -Z faces the tangent.
pub struct Frame {
  point:vec2, forward:vec2, right:vec2, metres:f32, curvature:f32
}
/// 四点平滑插值，u 从 0 到 1 经过中间两点。返回位置、切线、右向、每参数米数和有符号曲率。
pub fn segment(a:vec2,b:vec2,c:vec2,d:vec2,u:f32)->Frame{
  let v=(c-a)*0.5
  let k=(c-b)*3.0-2.0*v-0.5*(d-b)
  let h=(b-c)*2.0+v+0.5*(d-b)
  let dp=v+u*(2.0*k+3.0*u*h)
  let m=length(dp)
  let t=if m>0.00001{dp/m}else{vec2(0.0,-1.0)}
  let r=vec2(-t.y,t.x)
  return Frame{point:b+u*(v+u*(k+u*h)),forward:t,right:r,metres:m,
    curvature:dot(r,2.0*k+6.0*u*h)/max(m*m,0.000001)}
}
/// 从世界速度换算参数增量。内侧走短线，外侧走长线。偏移不应超过局部曲率半径。
pub fn advance(f:Frame,lateral:f32,metres:f32)->f32{
  if f.metres<0.00001{return 0.0}
  return metres/(f.metres*max(0.15,1.0-lateral*f.curvature))
}
/// 放置点。lateral 为向右的米数，height 为世界高度。
pub fn point(f:Frame,lateral:f32,height:f32)->vec3{
  let p=f.point+lateral*f.right
  return vec3(p.x,height,p.y)
}
/// 物体、镜头或装配件的坐标系。局部负 Z 指向前进方向。
pub fn pose(f:Frame,lateral:f32,height:f32)->Transform{
  return transform(point(f,lateral,height),yaw(atan2(-f.forward.x,-f.forward.y)),vec3(1.0))
}
