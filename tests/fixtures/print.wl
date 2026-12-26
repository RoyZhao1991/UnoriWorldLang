use s from "std/stock"
input az:f32=0.0
input dist:f32=1.0
texture Card[512,512] mipmap {
 rect(vec2(0.0),vec2(512.0),vec4(0.0,0.0,0.0,1.0),0.0)
 for i in 0..64 {
   rect(vec2(4.0*f32(i),0.0),vec2(2.0,512.0),vec4(1.0),0.0)
 }
 for i in 0..128 {
   rect(vec2(256.0,4.0*f32(i)),vec2(256.0,2.0),vec4(1.0),0.0)
 }
}
material Screen display { surface(f){ return Surface{albedo:sample2d(Card,f.uv).xyz,normal:f.normal} } }
world{place s.Panel with Screen at translate(vec3(0.0))}
on view(_a){
 camera{eye:vec3(sin(az)*dist,0.0,cos(az)*dist),look:vec3(0.0),fov:90deg,near:0.01}
}
