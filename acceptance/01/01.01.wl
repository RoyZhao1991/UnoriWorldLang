use s from "std/stock"
storage temperature:[f32;1024]
compute initialize(i) start -> temperature {
  return f32(i)/1023.0
}
material Field display {
  surface(f){
    let u=temperature[i32(f.uv.x*1023.0)]
    return Surface{normal:f.normal,albedo:vec3(u,0.3,1.0-u)}
  }
}
world {place s.Block with Field at Transform{}}
on view(_a){camera{eye:vec3(0.0,0.0,4.0),look:vec3(0.0)}}
