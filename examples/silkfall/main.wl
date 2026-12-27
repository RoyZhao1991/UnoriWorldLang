// Silkfall. The camera faces a silver mirror at Z=0. A loom at Z=4
// behind the eye is visible only on the return segment of that ray.
use s from "std/stock"
use n from "std/noise"
program "绯织    /    SILKFALL" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,reflectionBounces:1,rayTriangles:4,curve:"aces"}

const WIDTH:i32=257
const STRIPS:i32=10
const COUNT:i32=WIDTH*STRIPS
state live:bool=true
state breeze:bool=true
state cool:bool=false
state hud:bool=true
state held:bool=false
state grip:vec2=vec2(0.0)
state cursor:vec2=vec2(0.0)
state frame:i32=0
state clock:vec4=vec4(0.0)
state hand:vec4=vec4(0.0)
uniform indigo:f32=0.0

on key "Space" down {live=!live}
on key "KeyW" down {breeze=!breeze}
on key "KeyH" down {hud=!hud}
on key "KeyC" down {cool=!cool}
on key "KeyR" down {
  frame=-1
  held=false
  live=true
  hud=true
  breeze=true
  cool=false
  cursor=vec2(0.0)
  grip=vec2(0.0)
}
on pointer down(p,_button){held=true;grip=p;cursor=p}
on pointer move(p,_delta){if held{cursor=p}}
on pointer up(_p,_button){held=false}
on tick(_dt){
  if live {frame+=1}
  clock=vec4(f32(frame)/60.0,if breeze{1.0}else{0.0},if held{1.0}else{0.0},if live{1.0}else{0.0})
  hand=vec4(grip,cursor)
}

storage inputClock:[vec4;1] from clock
storage pin:[vec4;1] from hand
storage loom:[vec4;COUNT]
storage joints:[vec4;COUNT]

// Rest centreline, roll, half width and grain. Each strip is continuous
// across 256 intervals with its two ends clamped outside the picture.
fn abscissa(j:i32)->f32{return 4.0*f32(j)/f32(WIDTH-1)-2.0}
fn cut(i:i32)->vec4{
  let row=i/WIDTH
  let k=f32(row)
  let x=abscissa(i%WIDTH)
  let lift=0.24*x+0.17*sin(2.6*x-0.14)
  let a=2.05*x+k*1.41
  let y=lift+0.31*sin(a)+0.104*cos(4.0*x-0.43*k)
  let roll=2.2*x+0.68*sin(2.3*x+k)+k*1.07
  let width=if row==4 || row==6 {0.305}else{if row%3==0 {0.012}else{0.151}}
  return vec4(y,roll,width,n.hash(row))
}
compute warp(i) start -> loom {return cut(i)}
compute initial(_i) start -> joints {return vec4(0.0)}
// Semi-implicit integration of two damped spring chains per strip.
// XY are offsets from rest. ZW are their rates per second.
compute flutter(i,_step,dt) tick -> joints {
  let t=inputClock[0]
  let joint=joints[i]
  if t.w==0.0 {return joint}
  let j=i%WIDTH
  if t.x==0.0 || j==0 || j==WIDTH-1 {return vec4(0.0)}
  let x=abscissa(j)
  let ribbon=loom[i]
  let d=joints[i-1].xy+joints[i+1].xy-2.0*joint.xy
  let gust=sin(2.48*x-1.9*t.x+3.1*ribbon.w)
  let swirl=sin(4.2*x-2.75*t.x+6.1*ribbon.w)
  let wind=vec2(1.65*gust+0.75*swirl,6.0*swirl+4.4*gust)*t.y
  var anchor=vec2(0.0)
  if t.z>0.0 {
    let pull=pin[0]
    let offset=(vec2(x,ribbon.x)-pull.xy)*vec2(4.1,2.05)
    let gripForce=exp(-dot(offset,offset))
    let drag=pull.w-pull.y
    let goal=vec2(clamp(drag,-1.36,1.36),clamp(2.6*(pull.z-pull.x)+1.35*drag,-2.3,2.3))
    anchor=gripForce*(112.0*(goal-joint.xy)-11.0*joint.zw)
  }
  let spring=vec2(2480.0,1680.0)*d-vec2(13.0,11.0)*joint.xy
  let force=wind+spring-2.95*joint.zw+anchor
  let velocity=joint.zw+dt*force
  return vec4(joint.xy+dt*velocity,velocity)
}

fn shine(v:f32,scale:f32)->f32 {
  let d=v*scale
  return 1.0/(1.0+d*d)
}
fn backdrop(p:vec2)->vec3 {
  let r=length(p-vec2(-0.78,0.42))
  let shade=vec3(0.0056,0.002,0.0048)
  let haze=vec3(0.055,0.012,0.011)*exp(-1.95*r)
  let grain=n.value2(p*440.0)
  let q=p*18.0
  let salt=n.hash2(i32(floor(q.x)),i32(floor(q.y)))
  let dust=length(fract(q)-vec2(0.5))
  let sparks=smoothstep(0.94,0.996,salt)*shine(dust,29.0)
  return (shade+haze)*(0.83+0.35*grain)+vec3(1.0,0.52,0.24)*sparks*0.4
}
fn weave(p:vec2,k:i32,v:f32,roll:f32,seed:f32,speed:f32,aa:f32)->vec3{
  let thread=0.5+0.5*v
  let selvedge=1.0-abs(v)
  let warp=n.value2(vec2(p.x*3.1,thread*163.0))
  let yarn=n.value2(vec2(p.x*18.5,thread*336.0))
  let fiber=0.83+0.25*warp+0.12*yarn
  let fold=sin(17.0*thread+seed*10.0+p.x*1.7)
  let theta=roll+0.75*v+0.25*fold+0.037*warp
  let side=cos(theta)
  let spec=sin(theta-0.24)
  let sheen=shine(side+0.025,4.0)
  let lamp=shine(spec,12.0)
  let beam=shine(spec-0.06,32.0)
  let edge=shine(selvedge-0.024,39.0)
  let fresh=0.5+0.5*cos(roll+0.27*v)
  let red=mix(vec3(0.13,0.0014,0.012),vec3(1.24,0.061,0.039),fresh)
  let dye=mix(red,mix(vec3(0.014,0.016,0.13),vec3(0.018,0.48,0.72),fresh),indigo)
  let silk=if k==5{mix(dye,vec3(1.0,0.66,0.36),0.92)}else{dye}
  let gold=vec3(1.0,0.52,0.155)
  let trim=smoothstep(0.91-aa,0.94+aa,abs(v))*(1.0-smoothstep(0.958-aa,0.986+aa,abs(v)))
  let glint=0.5+2.6*lamp+0.8*sheen+0.35*abs(speed)
  let lacquer=0.17+0.83*abs(side)
  let body=silk*fiber*(0.10+0.84*lacquer*lacquer+0.36*sheen)
  let floss=vec3(1.0,0.56,0.42)*(0.29*lamp+0.15*beam)*fiber
  let foil=gold*fiber*glint
  let braid=0.33*shine(selvedge-0.124,58.0)+0.49*shine(selvedge-0.175,86.0)
  var ink=body+floss
  if k==6 {
    // A repeated lozenge and four-lobed bud in the warp coordinates.
    let lattice=vec2(p.x*5.5+seed,thread*3.0)
    let uv=abs(fract(lattice)-vec2(0.5))
    let diamond=uv.x+uv.y
    let bud=length(vec2(abs(uv.x-uv.y),abs(uv.x+uv.y-0.21)*0.58))
    let latticeEdge=shine(diamond-0.5,45.0)+0.7*shine(diamond-0.39,48.0)
    let flower=shine(bud-0.069,46.0)+shine(diamond,14.0)
    let lace=(latticeEdge+flower)*(1.0-smoothstep(0.03,0.12,aa))
    let jacquard=(0.48*lace+braid)*smoothstep(0.15,0.24,selvedge)
    let copper=mix(vec3(0.29,0.046,0.012),vec3(1.0,0.24,0.055),fresh)
    ink=copper*(0.08+0.62*lacquer)*fiber+foil*(0.65*jacquard+0.17*lamp+0.46*braid)
  }
  let seam=gold*(0.23*edge+0.51*trim+0.45*braid)*glint
  let face=if k%3==0 && k!=6 {foil}else{ink+seam}
  return face*(0.64+0.36*smoothstep(0.0,0.56,selvedge))
}
material Brocade {
  surface(f){
    let p=f.world.xy*0.5
    let q=clamp(0.25*(p.x+2.0),0.0,0.99999)*f32(WIDTH-1)
    let u=fract(q)
    var color=backdrop(p)
    for row in 0..STRIPS {
      let i=row*WIDTH+i32(q)
      let base=mix(loom[i],loom[i+1],u)
      let motion=mix(joints[i],joints[i+1],u)
      let y=p.y-base.x-motion.x
      let twist=base.y+motion.y
      let width=cos(twist)
      let radius=base.z*sqrt(0.014+width*width)
      let v=y/radius
      let aa=clamp(f.pixelSpan*0.45/radius,0.002,0.38)
      let outside=abs(y)-radius
      let shadow=exp(-17.0*max(0.0,outside))
      color*=1.0-0.73*shadow
      if abs(v)<1.0+aa {
        let cloth=weave(p,row,v,twist,base.w,motion.w,aa)
        color=mix(color,cloth,1.0-smoothstep(1.0-aa,1.0+aa,abs(v)))
      }
    }
    let falloff=1.0-0.88*smoothstep(0.72,1.0,abs(p.y))
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:color*falloff,unlit:true}
  }
}
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),rough:0.0,metal:1.0}}
}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(4.0)) radiance vec3(0.0)
  place s.Panel with Brocade at transform(vec3(0.0,0.0,4.0),yaw(180deg),vec3(10.0))
}
sky(_d){return vec3(0.0)}
on view(_a) {
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.6435011}
  grade{bloom:0.2,vignette:0.38}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  indigo=if cool{1.0}else{0.0}
  if hud {
    let right=hud_size().x-54.0
    let ivory=vec4(0.98,0.93,0.81,1.0)
    let brass=vec4(0.83,0.63,0.43,1.0)
    text(vec2(52.0,46.0),41.0,ivory,LEFT,"绯 织")
    text(vec2(54.0,106.0),14.0,brass,LEFT,"S I L K F A L L")
    if !live {text(vec2(54.0,143.0),16.0,brass,LEFT,"已 暂 停")}
    else if !breeze {text(vec2(54.0,143.0),16.0,brass,LEFT,"风 已 停")}
    if held && live {
      let point=vec2(640.0+360.0*cursor.x,360.0-360.0*cursor.y)
      radial(point,23.0,vec4(1.0,0.8,0.6,0.44),vec4(1.0,0.7,0.5,0.0))
      circle(point,2.2,ivory)
    }
    text(vec2(right,624.0),18.0,ivory,RIGHT,"拖动牵引    /    空格  暂停    C  换色")
    text(vec2(right,658.0),16.0,brass,RIGHT,"W  风    R  复位    H  隐藏")
  }
}
