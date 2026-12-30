// Texture scheduling test. The curved panel admits a detail page.
program "Painted tiles" {tick_rate:60hz}
input side:f32=0.0
mesh Tile {
  for y in 0..51 { for x in 0..51 {
    let u=f32(x)/50.0
    let v=f32(y)/50.0
    let p=vec3(u-0.5,v-0.5,0.03*sin(u*7.0)*cos(v*6.0))
    let k=vert_full(p,vec3(0.0,0.0,1.0),vec2(u,v))
    if x>0 && y>0 {quad(k-52,k-51,k,k-1)}
  }}
}
texture First[83,48] mipmap {rect(vec2(0.0),vec2(83.0,48.0),vec4(0.1,0.4,0.6,1.0),0.0)}
texture Second[48,97] mipmap {rect(vec2(0.0),vec2(48.0,97.0),vec4(0.8,0.1,0.3,1.0),0.0)}
material A {surface(f){return Surface{albedo:sample2d(First,f.uv).xyz,normal:f.normal}}}
material B {surface(f){return Surface{albedo:sample2d(Second,f.uv).xyz,normal:f.normal}}}
on view(_a){
 camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0),fov:56deg,near:0.03,range:21.0}
 draw Tile with A at Transform{pos:vec3(side-0.65,0.0,0.0)}
 draw Tile with B at Transform{pos:vec3(side+0.65,0.0,0.0)}
 text(vec2(360.0,40.0),18.0,vec4(1.0),CENTER,"设备恢复检查")
}
