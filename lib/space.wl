// A child joint named by the caller. Offset is measured in the parent's
// frame. Inverse mapping requires nonzero scale on every axis.
pub fn anchor(parent:Transform,offset:vec3)->Transform {
  return transform_mul(parent,translate(offset))
}
pub fn local(parent:Transform,p:vec3)->vec3 {
  let q=parent.rot
  return (quat(-q.x,-q.y,-q.z,q.w)*(p-parent.pos))/parent.scale
}
// Solve mount * plug = socket. Both frames use positive uniform scale.
pub fn mate(socket:Transform,plug:Transform)->Transform {
  let r=socket.rot*conjugate(plug.rot)
  let k=socket.scale/plug.scale
  return transform(socket.pos-r*(plug.pos*k),r,k)
}
fn segment(a:vec3,b:vec3,w:f32,col:vec4) {
  let p=hud_project(a)
  let q=hud_project(b)
  if p.z>0.0 && q.z>0.0 { line(p.xy,q.xy,w,col) }
}
pub fn grid(t:Transform,pitch:f32,radius:i32) {
  let k=clamp(radius,1,24)
  let w=f32(k)*pitch
  let col=vec4(0.67,0.82,0.93,0.29)
  for i in 0..k*2+1 {
    let s=pitch*f32(i-k)
    segment(transform_point(t,vec3(s,0.0,-w)),transform_point(t,vec3(s,0.0,w)),0.78,col)
    segment(transform_point(t,vec3(-w,0.0,s)),transform_point(t,vec3(w,0.0,s)),0.78,col)
  }
}
pub fn axes(t:Transform,length_:f32) {
  let origin=hud_project(t.pos)
  if origin.z<=0.0 { return }
  for i in 0..3 {
    let dir=if i==0 { vec3(1.0,0.0,0.0) } else { if i==1 { vec3(0.0,1.0,0.0) } else { vec3(0.0,0.0,1.0) } }
    let color=if i==0 { #ff6862 } else { if i==1 { #65eeb2 } else { #67aeff } }
    let tip=hud_project(transform_point(t,dir*length_))
    if tip.z>0.0 {
      line(origin.xy,tip.xy,2.2,vec4(color,1.0))
      circle(tip.xy,9.0,vec4(color,1.0))
      let p=tip.xy-vec2(0.0,8.0)
      let ink=vec4(0.02,0.045,0.08,1.0)
      if i==0 { text(p,12.0,ink,CENTER,"X") }
      if i==1 { text(p,12.0,ink,CENTER,"Y") }
      if i==2 { text(p,12.0,ink,CENTER,"Z") }
    }
  }
  circle(origin.xy,3.1,vec4(1.0))
}
