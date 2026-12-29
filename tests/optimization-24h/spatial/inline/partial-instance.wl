mesh Facet[2](k){
  let p=vec3(0.0)
  let u=if k==0{1.0}else{-1.0}
  let a=vert_full(p,vec3(0.0,u,0.0),vec2(0.0))
  let b=vert(vec3(1.0,0.0,0.0))
  let c=vert_full(vec3(0.0,1.0,0.0),vec3(0.0,0.0,1.0),vec2(0.0,1.0))
  let d=vert_full(vec3(0.0,0.0,-1.0),vec3(0.0,-1.0,0.0),vec2(0.0,1.0))
  let r=vert_full(p,vec3(0.0,u,0.0),vec2(1.0))
  let s=vert_full(p,vec3(0.0,-u,0.0),vec2(0.0))
  tri(a,b,c)
  tri(b,a,d)
  tri(r,b,c)
  tri(s,b,c)
  tri(a,b,c)
  crease(if k==0{0.0}else{3.14159265})
}
material Stone{surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}}}
world{
  for k in 0..8{
    place Facet[k%2] with Stone at translate(vec3(f32(k),0.0,0.0))
  }
}
on view(_a){camera{eye:vec3(3.5,0.0,10.0),look:vec3(3.5,0.0,0.0)}}
