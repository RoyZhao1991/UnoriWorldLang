use s from "std/stock"
storage signals:[i32;257]
storage doubled:[i32;257]
storage live:[i32;257]
compute initialize(i) start -> signals {return i}
compute advance(i) tick -> signals {return (signals[i]+1)%257}
compute twice(i) tick -> doubled {return 2*signals[i]}
compute sample(i) frame -> live {return doubled[i]+1}
material Wave display {
  surface(f){
    let n=live[i32(f.uv.x*256.0)]
    return Surface{normal:f.normal,albedo:vec3(f32(n)/513.0,0.2,0.5)}
  }
}
world {place s.Block with Wave at Transform{}}
on view(_a){camera{eye:vec3(0.0,0.0,4.0),look:vec3(0.0)}}
