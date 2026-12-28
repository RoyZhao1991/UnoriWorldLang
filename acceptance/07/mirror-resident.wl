// A/B show or hide each badge. 1/2 independently request fine geometry.
// Space exchanges positions, Up/Down move the pair, C changes colours, R resets.
use s from "std/stock"
program "07.03 · Rosettes in a mirror" {tick_rate:60hz,aspect:1.7777778,lod_px:0.25}
universe {adaptive:false}
cinema {reflection:"scene",rayTriangles:4096,curve:"linear"}

mesh Badge[2](k){
  let sides=120+24*k
  let petals=5.0+3.0*f32(k)
  let rings=7
  let n=vec3(0.0,0.0,1.0)
  vert_full(vec3(0.0),n,vec2(0.0))
  for j in 1..rings+1{
    let t=f32(j)/f32(rings)
    for i in 0..sides{
      let a=360deg*f32(i)/f32(sides)
      let r=t*(1.55+0.41*cos(petals*a)+0.15*cos(30.0*a))
      let z=0.18*t*sin(3.0*petals*a+12.0*t)
      vert_full(vec3(r*cos(a),r*sin(a),z),n,vec2(t,0.0))
    }
  }
  for i in 0..sides{
    let next=(i+1)%sides
    tri(0,1+i,1+next)
    for j in 0..rings-1{
      let a=1+j*sides+i
      let b=1+j*sides+next
      quad(a,a+sides,b+sides,b)
    }
  }
}
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.04}}
}
material Enamel {
  surface(f){
    let rim=smoothstep(0.06,0.10,abs(f.uv.x-0.72))
    return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:f.tint.xyz*(0.18+0.82*rim)}
  }
}
state want:[bool;2]=[true,false]
state status:[i32;2]=[0;2]
reside Badge when want -> status
state showA:bool=true
state showB:bool=true
state swap:bool=false
state cool:bool=false
state lift:f32=0.0
on key "Digit1" down {want[0]=!want[0]}
on key "Digit2" down {want[1]=!want[1]}
on key "KeyA" down {showA=!showA}
on key "KeyB" down {showB=!showB}
on key "Space" down {swap=!swap}
on key "KeyC" down {cool=!cool}
on key "ArrowUp" down {lift=min(lift+0.75,0.75)}
on key "ArrowDown" down {lift=max(lift-0.75,-0.75)}
on key "KeyR" down {
  want[0]=true;want[1]=false;showA=true;showB=true;swap=false;cool=false;lift=0.0
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0)) radiance vec3(0.0)
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let x=if swap {2.35} else {-2.35}
  let back=quat(0.0,1.0,0.0,0.0)
  let ink=if cool {vec3(0.38,0.12,0.96)} else {vec3(0.96,0.20,0.05)}
  let light=if cool {vec3(0.16,0.92,0.30)} else {vec3(0.04,0.66,0.95)}
  if showA {
    draw Badge[0] with Enamel at transform(vec3(x,lift,4.0),back,vec3(1.0)) tint vec4(ink,1.0)
  }
  if showB {
    draw Badge[1] with Enamel at transform(vec3(-x,lift,4.0),back,vec3(1.0)) tint vec4(ink,1.0) radiance light
  }
}
