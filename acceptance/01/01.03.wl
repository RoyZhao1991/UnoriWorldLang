use s from "std/stock"
storage cells:[vec2;1025]
compute seed(i) start -> cells {return vec2(f32(i),0.0)}
compute shift(i) tick -> cells {
  let last=cells[(i+1024)%1025]
  return vec2(last.x,last.y+1.0)
}
material Grid display {
  surface(f){
    let p=cells[i32(f.uv.x*1024.0)]
    return Surface{normal:f.normal,albedo:vec3(p.x/1024.0,0.2,0.7)}
  }
}
world {place s.Block with Grid at Transform{}}
on view(_a){camera{eye:vec3(0.0,0.0,4.0),look:vec3(0.0)}}
