// A finite 64 x 64 lattice of point lights at z = 0.55. The receiving
// rectangle is 1.8 by 1.2. Cull by a conservative x/y interval, then by
// exact squared distance to the receiver. Full scan is the control path.
use s from "std/stock"
program "07.06 · 光源覆盖与接触阴影" {tick_rate:60hz}
cinema {contact:1.0}
input center:vec2=vec2(0.0)
input fullScan:bool=false
input blocker:bool=true
input offset:f32=0.0
input intensity:f32=0.64
material Diffuse {surface(f){return Surface{normal:f.normal,albedo:vec3(0.8),rough:0.85}}}
sky(_d){return vec3(0.0)}
on view(_a){
  let p=vec3(center,0.0)
  camera{eye:p+vec3(0.0,0.0,2.0),look:p,fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  draw s.Panel with Diffuse at transform(p,NO_ROTATION,vec3(1.8,1.2,1.0))
  if blocker{
    draw s.Panel with s.Lamp at transform(p+vec3(offset,0.0,0.2),NO_ROTATION,vec3(0.12,0.85,1.0)) tint vec4(0.0)
  }
  let half=vec2(0.9,0.6)
  let radius=1.2
  let extent=half+vec2(radius)
  let lower=ceil((center-extent)/0.8+vec2(31.5))
  let upper=floor((center+extent)/0.8+vec2(31.5))
  let x0=if fullScan{0}else{clamp(i32(lower.x),0,64)}
  let x1=if fullScan{64}else{clamp(i32(upper.x)+1,0,64)}
  let y0=if fullScan{0}else{clamp(i32(lower.y),0,64)}
  let y1=if fullScan{64}else{clamp(i32(upper.y)+1,0,64)}
  for j in y0..y1{
    for i in x0..x1{
      let xy=(vec2(f32(i),f32(j))-vec2(31.5))*0.8
      let delta=max(abs(xy-center)-half,vec2(0.0))
      if dot(delta,delta)+0.55*0.55<radius*radius{
        let color=if (i+j)%2==0{vec3(1.0,0.39,0.1)}else{vec3(0.1,0.45,1.0)}
        light{at:vec3(xy,0.55),color:color*intensity,radius:radius}
      }
    }
  }
}
