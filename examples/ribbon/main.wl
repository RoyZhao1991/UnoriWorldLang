// Space freezes the glass and sun. R reverses the sweep.
use s from "std/stock"
use form from "std/form"
program "三棱光  /  连续玻璃" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:"scene",rayTriangles:40,reflectionLayers:2,rayMediumDepth:1,raySunPaths:9,curve:"aces"}

state live:bool=true
state speed:f32=1.0
state seconds:f32=0.0
uniform phase:f32=0.0
on tick(dt){if live {seconds+=speed*dt}}
on key "Space" down {live=!live}
on key "KeyR" down {speed=-speed}

mesh Pane {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}
}
material Plaster {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.82),ior:1.0,rough:0.8}}
}
// x and y are local surface coordinates. t is wave time in seconds.
fn ripple(x:f32,y:f32,t:f32,gain:f32)->vec3 {
  let a=16.0*x+2.0*y+1.25*sin(6.2*y+2.1*x+0.41*t)+0.72*sin(5.7*y-3.4*x-0.64*t)+0.81*t
  let b=23.0*y-2.8*x+1.20*cos(7.8*x-1.5*y-0.25*t)+0.59*sin(7.9*x+3.25*y+0.37*t)-0.79*t
  return normalize(vec3(gain*vec2(0.0074*sin(a),0.0082*sin(b)),1.0))
}

// One continuous pane, with three local wave fields and a graded dye.
material Glass medium two_sided {
  surface(f){
    let x=f.world.x
    let y=f.world.y
    let band=y+0.063*sin(4.0*x+phase*0.7)+0.031*cos(7.3*x-phase)
    let a=smoothstep(-0.46,-0.14,band)
    let b=smoothstep(0.14,0.46,band)
    let amber=vec3(0.025,0.15,0.65)
    let jade=vec3(0.45,0.03,0.18)
    let cobalt=vec3(0.62,0.23,0.035)
    let dye=mix(mix(amber,jade,a),cobalt,b)
    var n=f.normal
    if n.z>0.5 {
      let warm=ripple(x-3.0,y+0.6,phase,1.2)
      let middle=ripple(x-2.5,y,-phase*0.75,0.9)
      let cool=ripple(x-3.6,y-0.6,phase*1.4,1.6)
      n=normalize(mix(mix(warm,middle,a),cool,b))
    }
    return Medium{normal:n,ior:1.5,boundary:true,rough:0.0,caustics:1.0,absorption:dye}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(1.0,0.6,1.0)) radiance vec3(0.0)
  place Pane with Glass at transform(vec3(3.6,0.0,7.0),NO_ROTATION,vec3(2.3,0.89,1.0))
  place s.Panel with Plaster at transform(vec3(0.0,0.0,12.0),quat(0.0,1.0,0.0,0.0),vec3(3.6,2.2,1.0))
}
on view(a){
  phase=seconds+if live {speed*a/60.0} else {0.0}
  let angle=0.033*sin(0.52*phase)
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.10}
  sun{dir:vec3(0.6*cos(angle),0.6*sin(angle),-0.8),color:vec3(1.65),ambient:0.0}
  grade{bloom:0.052,vignette:0.15}
}
