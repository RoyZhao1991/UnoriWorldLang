// Dynamic additional diffuse lights in five overlapping groups. The
// folded version is the independent linearity check for equal positions.
use s from "std/stock"
program "07.06 · 成簇移动点光" {tick_rate:60hz}
cinema {lights:"lamps",lightCount:"used",contact:1.0,rayTriangles:0}
state lamps:[vec4;8192]=[vec4(0.0);8192]
state used:i32=0
state phase:f32=0.0
input count:i32=193
input folded:bool=false
input shift:f32=0.0
input speed:f32=0.8
input radius:f32=2.4
input blocker:bool=true
input offset:f32=0.0
material Diffuse {surface(f){return Surface{normal:f.normal,albedo:vec3(0.8),rough:0.85}}}
sky(_d){return vec3(0.0)}

fn populate(){
  if count<0 || count>4096{used=count;return}
  used=if folded{min(count,5)}else{count}
  for i in 0..used{
    let g=i%5
    let theta=f32(g)*TAU/5.0+phase
    let at=vec3(shift+0.56*cos(theta),0.33*sin(theta),0.68+0.07*f32(g))
    let tint=if g<2{vec3(1.0,0.28,0.05)}else{vec3(0.08,0.48,1.0)}
    let copies=if folded {1+(count-1-g)/5} else {1}
    lamps[2*i]=vec4(at,radius)
    lamps[2*i+1]=vec4(tint*(f32(copies)/f32(count)),0.0)
  }
}
on start{populate()}
on tick(dt){phase+=dt*speed;populate()}
on view(_alpha){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  draw s.Panel with Diffuse at transform(vec3(0.0),NO_ROTATION,vec3(1.8,1.2,1.0))
  if blocker{
    draw s.Panel with s.Lamp at transform(vec3(offset,0.0,0.22),NO_ROTATION,vec3(0.12,0.85,1.0)) tint vec4(0.0)
  }
}
