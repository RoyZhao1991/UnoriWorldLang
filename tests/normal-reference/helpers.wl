fn curlWave(p:vec3,q:vec3,t:f32)->vec3{
  let phase=dot(p,q)+t
  let u=cross(p,q)
  return vec3(sin(phase+u.x),cos(u.y-phase),sin(0.5*u.z+phase))
}
fn ripple(p:vec3,n:vec3,t:vec4)->vec3{
  let q=0.5*p.yzx+t.xyz
  let a=curlWave(p,q,t.w)
  let b=curlWave(q+0.25*a,p.zxy,0.5*p.z)
  return normalize(n+0.25*a-0.125*b+0.0625*cross(a,b))
}
