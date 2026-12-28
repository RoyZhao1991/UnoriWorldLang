// The lens is entirely outside the camera frustum, between the sun and
// the seabed. Space freezes time, W calms the waves, C toggles focusing.
use s from "std/stock"
use form from "std/form"
use noise from "std/noise"
program "螺光   /   NACRE" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:"scene",rayTriangles:16,reflectionLayers:2,rayMediumDepth:1,curve:"aces"}

state live:bool=true
state calm:bool=false
state focus:bool=true
state seconds:f32=0.0
uniform swell:vec3=vec3(0.0,1.0,1.0)
on tick(dt){if live {seconds+=dt}}
on key "Space" down {live=!live}
on key "KeyW" down {calm=!calm}
on key "KeyC" down {focus=!focus}

mesh Pane {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Glass medium two_sided {
  surface(f){
    var n=f.normal
    // Slow cross swells bend two shorter wave trains at the exit face.
    if n.z>0.5 {
      let x=f.world.x-3.0
      let y=f.world.y
      let t=swell.x
      let a=16.0*x+2.0*y+1.25*sin(6.2*y+2.1*x+0.41*t)+0.72*sin(5.7*y-3.4*x-0.64*t)+0.81*t
      let b=23.0*y-2.8*x+1.20*cos(7.8*x-1.5*y-0.25*t)+0.59*sin(7.9*x+3.25*y+0.37*t)-0.79*t
      n=normalize(vec3(swell.y*vec2(0.0074*sin(a),0.0082*sin(b)),1.0))
    }
    return Medium{normal:n,ior:1.5,boundary:true,rough:0.0,caustics:swell.z,
      absorption:vec3(0.105,0.041,0.012)}
  }
}

// Unroll the logarithmic spiral into one strip. Its coordinates are
// the total turn, the fraction across the whorl and the rounded lip.
fn shell(p:vec2)->vec3 {
  let r=max(0.001,length(p))
  let angle=fract((atan2(p.y,p.x)+0.225)/TAU)*TAU
  let w=(log(0.76/r)/0.157-angle)/TAU
  let u=fract(w)
  let turn=angle+floor(w)*TAU
  let lip=(turn+0.88*sqrt(u*(1.0-u)))*r
  return vec3(turn,u,lip)
}

// Sparse grains of pyrite in dark volcanic sand.
fn pyrite(p:vec2)->f32 {
  let q=p*21.0
  let cell=floor(q)
  let salt=noise.hash2(i32(cell.x),i32(cell.y))
  let centre=vec2(0.22)+0.56*fract(vec2(13.51,83.76)*salt)
  let size=0.045+0.095*fract(9.2*salt)
  return smoothstep(0.81,0.97,salt)*(1.0-smoothstep(size*0.35,size,length(fract(q)-centre)))
}
material Seabed {
  surface(f){
    let p=f.world.xy
    let d=p+vec2(0.37,0.066)
    let r=max(length(d),0.001)
    let spiral=shell(d)
    let turn=spiral.x
    let u=spiral.y
    let grain=noise.value2(p*420.0)
    let silt=noise.value2(p*10.0)
    let fleck=pyrite(p)
    let current=0.5+0.5*sin(29.0*p.y-10.0*p.x+2.2*sin(4.0*p.x+1.6*p.y)+silt)
    let shoal=smoothstep(-1.3,1.0,p.y+0.42*p.x+0.31*silt)
    let sand=mix(vec3(0.008,0.027,0.066),vec3(0.024,0.18,0.19),shoal)
    let contact=smoothstep(-0.012,0.008,shell(d+vec2(0.035,-0.003)).z)
    let bed=sand*(0.53+0.20*silt+0.41*grain+0.26*current)+vec3(0.91,0.57,0.19)*fleck
    let base=bed*(1.0-0.76*contact)
    if spiral.z < -0.003 {
      let n=normalize(vec3(0.08*(grain-0.5),0.11*(current-0.5),-1.0))
      return Surface{normal:n,albedo:base,rough:0.71,ior:1.17,metal:0.55*fleck}
    }

    // The old chambers retain thin mineral walls and layers of nacre.
    let rib=3.76*turn-0.75*sin(PI*u)+0.68*u
    let band=fract(rib)
    let gap=min(band,1.0-band)*0.26*r
    let closed=smoothstep(0.86,1.18,turn)*smoothstep(0.016,0.065,r)
    let chalk=closed*(1.0-smoothstep(0.003,0.012+0.017*r,gap))
    let vein=closed*(1.0-smoothstep(0.0007,0.003,gap))
    let edge=min(min(u,1.0-u)*r,abs(spiral.z))
    let rim=1.0-smoothstep(0.0015,0.006,edge)
    let layer=0.5+0.5*cos(11.0*u+turn+0.51*sin(25.0*u)+1.32*silt)
    let pearl=mix(vec3(0.115,0.25,0.26),vec3(0.77,0.60,0.41),0.22+0.54*layer+0.24*chalk)
    let enamel=pearl*(0.61+0.37*sin(PI*u)+0.25*grain+0.08*sin(74.0*u+4.0*silt))
    let ink=mix(enamel,vec3(0.72,0.38,0.105),rim)
    let color=mix(base,ink*(1.0-0.79*vein),smoothstep(-0.003,0.003,spiral.z))
    let radial=d/r
    let slope=radial*(0.31*cos(PI*u))+vec2(-radial.y,radial.x)*(0.11*sin(TAU*band)*closed)
    return Surface{normal:normalize(vec3(slope,-1.0)),albedo:color,rough:0.39,metal:0.51*rim,ior:1.36}
  }
}
material Silver {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Silver at transform(vec3(0.0),NO_ROTATION,vec3(1.0,0.6,1.0)) radiance vec3(0.0)
  place Pane with Glass at transform(vec3(3.6,0.0,7.0),NO_ROTATION,vec3(2.3,2.0,1.0))
  place s.Panel with Seabed at transform(vec3(0.0,0.0,12.0),quat(0.0,1.0,0.0,0.0),vec3(3.6,2.2,1.0))
}
on view(a){
  let t=seconds+if live {a/60.0} else {0.0}
  swell=vec3(t,if calm {0.42} else {1.0},if focus {1.0} else {0.0})
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.10}
  sun{dir:vec3(0.6,0.0,-0.8),color:vec3(1.54,1.49,1.34),ambient:0.0}
  grade{bloom:0.052,vignette:0.27}
}
