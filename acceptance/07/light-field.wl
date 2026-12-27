// All 4096 points are registered. No author-side camera or receiver filter.
use s from "std/stock"
program "07.06 · 流动光阵" {tick_rate:60hz}
cinema {lights:"lamps",lightCount:"used",contact:0.0,rayTriangles:0}
state lamps:[vec4;8192]=[vec4(0.0);8192]
state used:i32=4096
state phase:f32=0.0
fn populate(){
  for j in 0..64{
    let y=f32(j)*0.05-1.575
    let wave=0.11*sin(phase*1.2+y*4.0)
    for i in 0..64{
      let k=j*64+i
      let x=f32(i)*0.085-2.6775
      let z=0.21+0.045*cos(x*8.0+phase)+wave*0.25
      let tint=mix(vec3(1.0,0.16,0.03),vec3(0.04,0.46,1.0),0.5+0.5*sin(x*3.5-4.0*y+phase))
      lamps[2*k]=vec4(x+wave,y,z,0.32)
      lamps[2*k+1]=vec4(tint*0.012,0.0)
    }
  }
}
on start{populate()}
on tick(dt){phase+=dt*1.8;populate()}
material Receiver {surface(f){return Surface{normal:f.normal,albedo:vec3(0.8),rough:0.9}}}
sky(_d){return vec3(0.0)}
on view(_alpha){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  draw s.Panel with Receiver at transform(vec3(0.0),NO_ROTATION,vec3(3.52,1.96,1.0))
}
