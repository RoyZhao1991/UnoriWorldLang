use s from "std/stock"
storage spectrum:[vec4;512]
compute wave(i,step) tick -> spectrum {
  let x=f32(i)*0.035+0.125*f32(step)
  return vec4(0.5+0.5*cos(x),0.4,0.5+0.5*sin(x),1.0)
}
material Band display {
  surface(f){
    return Surface{normal:f.normal,albedo:spectrum[i32(f.uv.x*511.0)].xyz}
  }
}
world {place s.Block with Band at Transform{scale:vec3(2.0,1.0,0.05)}}
on view(_a){camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0)}}
