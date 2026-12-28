// Space freezes the water and sun. R reverses the sweep.
use optical from "../../optical-exit/cobalt.wl"
use s from "std/stock"
use form from "std/form"
use wave from "../../../acceptance/07/functions/shared/wave.wl"
program "三棱光  /  TRIPTYCH" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:"scene",rayTriangles:40,reflectionLayers:2,rayMediumDepth:1,raySunPaths:9,curve:"aces"}

state live:bool=true
state speed:f32=1.0
state seconds:f32=0.0
uniform phase:f32=0.0
on tick(dt){if live {seconds+=speed*dt}}
on key "Space" down {live=!live}
on key "KeyR" down {speed=-speed}

// Directional transport for the interior of the moving Cobalt pane.
// Height controls receiver sample density, independently of the canvas.
// The camera, mirror offset and z=12 receiver imply a half-width of
// 13.996*tan(.05) at unit aspect. Keep two words near a fold.
const H:i32=1080
const W:i32=H*16/9
const FIRST:i32=H*28/1000
const ROWS:i32=(H*19/100+3)/4
const N:i32=W*ROWS
const STRIDE:i32=7
storage timeValue:[f32;1] from phase
storage points:[vec4;N]
storage paths:[vec4;N*STRIDE]
storage strip0:[vec4;N]
storage strip1:[vec4;N]
storage strip2:[vec4;N]
storage strip3:[vec4;N]

fn targetAt(i:i32)->vec4{
  let p=vec2(f32(2*(i%W)+1-W),f32(H-1-2*(FIRST+i/W)))
  let scale=1080.0/f32(H)
  return vec4(p*(scale*0.00064849853515625),p*(scale*4.937458602779013e-9))
}
fn exposureAt(i:i32)->vec4{
  let p=points[i]
  let head=paths[i*STRIDE]
  if head.y>0.0 || head.x<1.0{return vec4(0.0)}
  var sum=vec3(0.0)
  for j in 0..i32(head.x){
    let r=paths[i*STRIDE+1+j]
    if !optical.project_valid(r.xy,timeValue[0]) || abs(r.z)<1.0e-12{return vec4(0.0)}
    sum+=optical.power(p.xy+p.zw,r,timeValue[0])
  }
  // power includes the reference illumination. The renderer applies
  // actual light colour after resolving the material.
  return vec4(sum/1.65,head.x)
}
compute plane0(i) frame -> points{return targetAt(i+0*N)}
compute roots0 frame -> paths = inverse(optical.project,points,
  [-1.92,0.72,-0.29,0.29],[330,73],phase)
compute gather0(i) frame -> strip0{return exposureAt(i)}
compute plane1(i) frame -> points{return targetAt(i+1*N)}
compute roots1 frame -> paths = inverse(optical.project,points,
  [-1.92,0.72,-0.29,0.29],[330,73],phase)
compute gather1(i) frame -> strip1{return exposureAt(i)}
compute plane2(i) frame -> points{return targetAt(i+2*N)}
compute roots2 frame -> paths = inverse(optical.project,points,
  [-1.92,0.72,-0.29,0.29],[330,73],phase)
compute gather2(i) frame -> strip2{return exposureAt(i)}
compute plane3(i) frame -> points{return targetAt(i+3*N)}
compute roots3 frame -> paths = inverse(optical.project,points,
  [-1.92,0.72,-0.29,0.29],[330,73],phase)
compute gather3(i) frame -> strip3{return exposureAt(i)}

fn exposure(i:i32)->vec4{
  if i<N{return strip0[i]}
  if i<2*N{return strip1[i-N]}
  if i<3*N{return strip2[i-2*N]}
  return strip3[i-3*N]
}

mesh Pane {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}
}
material Plaster {
  surface(f){
    let base=Surface{normal:f.normal,albedo:vec3(0.82),ior:1.0,rough:0.8}
    let p=f.world.xy
    // Both interfaces must lie inside the finite pane. A negative
    // azimuth can move the entry point out of Cobalt and into Jade.
    if sin(0.52*phase)<0.0 || abs(p.x)>=1.25 || p.y<0.4 || p.y>0.66 {return base}
    let eye=normalize(vec3(-p,-13.996))
    if length(eye-f.view)>0.00001{return base}
    let pixel=round(p*vec2(1.0,-1.0)*(f32(H)/1.400767500848082)+vec2(f32(W-1),f32(H-1))*0.5)
    let i=i32(pixel.x)+(i32(pixel.y)-FIRST)*W
    if i<0 || i>=4*N{return base}
    let q=targetAt(i)
    if length(q.xy+q.zw-p)>0.000002{return base}
    let response=exposure(i)
    if response.w<1.0{return base}
    return with_solar(base,response.xyz)
  }
}
material Amber medium two_sided {
  surface(f){
    var n=f.normal
    if n.z>0.5 {
      n=wave.normal(f.world.x-3.0,f.world.y+0.6,phase,1.2)
    }
    return Medium{normal:n,ior:1.5,boundary:true,rough:0.0,caustics:1.0,absorption:vec3(0.025,0.15,0.65)}
  }
}
material Jade medium two_sided {
  surface(f){
    var n=f.normal
    if n.z>0.5 {
      n=wave.normal(f.world.x-2.5,f.world.y,-phase*0.75,0.9)
    }
    return Medium{normal:n,ior:1.5,boundary:true,rough:0.0,caustics:1.0,absorption:vec3(0.45,0.03,0.18)}
  }
}
material Cobalt medium two_sided {
  surface(f){
    var n=f.normal
    if n.z>0.5 {
      n=normalize(vec3(optical.slopeAt(f.world.xy-vec2(3.6,0.6),phase),1.0))
    }
    return Medium{normal:n,ior:1.5,boundary:true,rough:0.0,caustics:1.0,absorption:vec3(0.62,0.23,0.035)}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(1.0,0.6,1.0)) radiance vec3(0.0)
  place Pane with Amber at transform(vec3(3.6,-0.6,7.0),NO_ROTATION,vec3(2.3,0.29,1.0))
  place Pane with Jade at transform(vec3(3.6,0.0,7.0),NO_ROTATION,vec3(2.3,0.29,1.0))
  place Pane with Cobalt at transform(vec3(3.6,0.6,7.0),NO_ROTATION,vec3(2.3,0.29,1.0))
  place s.Panel with Plaster at transform(vec3(0.0,0.0,12.0),quat(0.0,1.0,0.0,0.0),vec3(3.6,2.2,1.0))
}
on view(a){
  phase=seconds+if live {speed*a/60.0} else {0.0}
  let angle=0.033*sin(0.52*phase)
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.10}
  sun{dir:vec3(0.6*cos(angle),0.6*sin(angle),-0.8),color:vec3(1.65),ambient:0.0}
  grade{bloom:0.052,vignette:0.15}
}
