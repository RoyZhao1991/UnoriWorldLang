mesh Fold[2](k){
  let s=1.0-2.0*f32(k)
  for j in 0..3{
    let t=if j==1 {-s} else {s}
    let n=vec3(-0.6*t,0.0,-0.8)
    let x=1.8-1.2*f32(j)
    let z=0.45*t
    let u=f32(j)/3.0
    let w=f32(j+1)/3.0
    let a=vert_full(vec3(x,-1.5-z,-z),n,vec2(u,0.0))
    let b=vert_full(vec3(x-1.2,-1.5+z,z),n,vec2(w,0.0))
    let c=vert_full(vec3(x,1.5-z,-z),n,vec2(u,1.0))
    let d=vert_full(vec3(x-1.2,1.5+z,z),n,vec2(w,1.0))
    tri(a,b,c)
    tri(c,b,d)
  }
}
