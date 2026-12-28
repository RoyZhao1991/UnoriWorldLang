material Water medium two_sided {
  surface(f){
    let p=f.world
    let q=0.5*p.yzx+f.tint.xyz
    let s=dot(p,q)+f.tint.w
    let u=cross(p,q)
    let a=vec3(sin(s+u.x),cos(u.y-s),sin(0.5*u.z+s))
    let r=q+0.25*a
    let h=p.zxy
    let t=dot(r,h)+0.5*p.z
    let v=cross(r,h)
    let b=vec3(sin(t+v.x),cos(v.y-t),sin(0.5*v.z+t))
    let n=normalize(f.normal+0.25*a-0.125*b+0.0625*cross(a,b))
    return Medium{normal:n,ior:1.5,boundary:true,rough:0.0,caustics:0.7}
  }
}
