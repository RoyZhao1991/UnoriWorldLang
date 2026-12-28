// Distances in metres. Each offset is relative to an ink sample, which
// only exists during layout. Neither the font nor the screen alters forces.
use rules from "std/rules"
use motion from "std/motion"
use stock from "std/stock"
use noise from "std/noise"
use shapes from "../shared/shapes.wl"
program "浮力之外  /  UP" {tick_rate:60hz}

input scene:i32=0
input elapsed:f32=0.0
input paused:bool=false
input aspect:f32=1.7777778
input lift:f32=1.8
input finish:i32=1
output vertical:f32=0.0
output normal:f32= -9.81
output authority:i32=0
output guidance:i32=0
output height:f32=0.0
output speed:f32=0.0
output beadHeight:f32=0.0
output spread:f32=0.0

const N:i32=4608
const FALL:vec3=vec3(0.0,-9.81,0.0)
const HOME:motion.Point=motion.Point{pos:vec3(0.0)}
const STOP:f32= -3.4
state cloud:[motion.Point;N]=[HOME;N]
state bead:motion.Point=HOME
state previous:i32= -1
state strength:f32=1.8
state startTime:f32=0.0
imprint ink[N] from "source.word" fit

presentation {
  version:1,lang:"zh-CN",brand:"字与重力    /    MOTION LAB",
  accent:#7cebe8,foreground:#f4f7ff,background:#08152b,autoplay:true,loop:true,
  controls:{scene:{bind:"index"},elapsed:{bind:"elapsed"},paused:{bind:"paused"},aspect:{bind:"aspect"},
    finish:{label:"字面",min:0,max:3},
    lift:{label:"向上加速度",min:0.8,max:2.4,unit:" m/s²"}},
  chapters:[
    {id:"hold",title:"字悬着，球落下",kicker:"01    /    局部悬停",duration:10,layout:"feature",
      nodes:[
        {id:"source",kind:"text",flow:{leading:1.65},rich:[
          {id:"word",text:"UP",font:"Georgia, serif",weight:700,color:#7cebe8},
          {text:" 悬在空中。切换材质，金球照常下落。"}]},
        {id:"coatings",kind:"group",layout:"row",nodes:[
          {id:"metal",kind:"action",action:"set",changes:{finish:1},active:"values.finish",equals:1,label:"金属"},
          {id:"glass",kind:"action",action:"set",changes:{finish:2},active:"values.finish",equals:2,label:"玻璃"},
          {id:"water",kind:"action",action:"set",changes:{finish:3},active:"values.finish",equals:3,label:"水面"},
          {id:"light",kind:"action",action:"set",changes:{finish:0},active:"values.finish",equals:0,label:"发光"}
        ]},
        {id:"launch",kind:"action",tone:"primary",action:"next",label:"让字粒上升"}
      ]},
    {id:"fly",title:"散开，再聚成字",kicker:"02    /    逆向加速",duration:7.5,layout:"feature",
      nodes:[
        {id:"source",kind:"text",flow:{leading:1.65},rich:[
          {id:"word",text:"UP",font:"Arial, sans-serif",weight:900,color:#cfb4ff},
          {text:" 换为无衬线体。字粒升空后重聚。"}]},
        {id:"tune",kind:"control",control:"lift",step:0.1},
        {id:"drop",kind:"action",tone:"primary",action:"next",label:"解除字粒控制"}
      ]},
    {id:"free",title:"一起下落",kicker:"03    /    恢复重力",duration:4,layout:"feature",
      nodes:[
        {id:"source",kind:"text",flow:{leading:1.65},rich:[
          {id:"word",text:"UP",font:"Arial, sans-serif",weight:900,color:#cfb4ff},
          {text:" 保留初速度，和金球一样受重力。"}]},
        {id:"again",kind:"action",tone:"primary",action:"reset",label:"重放实验"}
      ]}
  ]
}

fn nonpenetrating(p:motion.Point)->motion.Point{
  if p.pos.y<STOP && p.velocity.y<0.0{
    return motion.Point{pos:vec3(p.pos.x,STOP,p.pos.z)}
  }
  return p
}
fn advance(dt:f32){
  let change=scene!=previous
  if change{bead=HOME}
  let relaunch=scene==1 && (change || strength!=lift)
  if relaunch{startTime=elapsed}
  let age=elapsed-startTime
  let none=rules.release()
  let anchor=rules.Vector{value:vec3(0.0),active:scene==0}
  let reverse=rules.Vector{value:vec3(0.0,lift,0.0),active:scene==1}
  let restoring=rules.Vector{value:vec3(0.0),active:scene==1 && age>=1.2}
  let letterForce=rules.resolve3(FALL,none,reverse,anchor)
  let reference=rules.resolve3(FALL,none,none,none)
  let destination=rules.resolve3(vec3(0.0),none,restoring,anchor)
  authority=letterForce.source
  guidance=destination.source
  vertical=letterForce.value.y
  normal=reference.value.y
  let pull=if guidance==rules.EXPLICIT {1.0} else {
    if guidance==rules.CUSTOM {smoothstep(1.2,2.8,age)} else {0.0}
  }
  bead=nonpenetrating(motion.guide(bead,vec3(0.0),vec3(0.0),reference.value,0.0,0.0,dt))
  beadHeight=bead.pos.y
  spread=0.0
  for i in 0..N{
    var p=cloud[i]
    if relaunch || (change && scene==0){p=HOME}
    if relaunch{
      // Deliberate launch impulse, independent of the force law.
      let drift=vec3(noise.hash2(i,2)-0.5,noise.hash2(i,3),noise.hash2(i,4)-0.5)
      p.velocity=drift*vec3(1.65,1.16,2.2)
    }
    let q=nonpenetrating(motion.guide(p,destination.value,vec3(0.0),letterForce.value,pull,10.0,dt))
    cloud[i]=q
    spread=max(spread,dot(q.pos,q.pos))
  }
  spread=sqrt(spread)
  height=cloud[0].pos.y
  speed=cloud[0].velocity.y
  previous=scene
  strength=lift
}
on start {advance(0.0)}
on tick(dt){
  if !paused || scene!=previous || strength!=lift{
    advance(if paused {0.0} else {dt})
  }
}

sky(d,lighting){
  if lighting{
    let strip=1.0-smoothstep(0.045,0.25,abs(d.y-0.3*d.x-0.12))
    let fill=1.0-smoothstep(0.04,0.12,abs(d.x+0.43))
    return #446191+#fff7db*(2.65*strip)+#b5e9ff*(1.45*fill)
  }
  let distanceToGlow=length(d.xy-vec2(0.17,0.0))
  return mix(#070e21,#1d3157,1.0-smoothstep(0.0,0.43,distanceToGlow))
}
mesh Orb{shapes.ball(vec3(0.0),1.0,48,0.0,0.0);seal()}
material Gold{
  surface(f){
    let edge=pow(1.0-abs(dot(f.normal,f.view)),2.0)
    return Surface{albedo:#ef9a37,normal:f.normal,metal:0.47,rough:0.19,clearcoat:0.4,
      glow:#ff962a*(0.35+edge*1.45)}
  }
}
// Material choice and wave phase reach only the rendering pass.
material Brass{
  surface(f){
    let tilt=0.36*sin(f.world.x*3.0+f.world.y*6.5)
    let n=normalize(f.normal+vec3(0.13*f.local.x,tilt+0.11*f.local.y,0.0))
    return Surface{normal:n,albedo:#ffb96a,metal:1.0,rough:0.22,anisotropy:0.4,grain:0.21}
  }
}
material Crystal medium{
  surface(f){
    let n=normalize(f.normal+vec3(f.local.xy*0.43,0.0))
    return Medium{normal:n,ior:1.52,thickness:f.tint.w,rough:0.07,
      absorption:vec3(12.5,2.0,0.9),scattering:vec3(1.2,4.2,7.5)}
  }
}
material Ripple{
  surface(f){
    let uv=f.world.xy
    let t=f.tint.w
    let a=uv.x*5.5+uv.y*10.2+2.0*t
    let b=uv.x*2.5-uv.y*17.3-1.3*t
    let ripple=vec3(0.17*cos(a)+0.12*cos(b),0.33*cos(a)-0.28*cos(b),0.0)
    let n=normalize(f.normal+ripple)
    return Surface{normal:n,albedo:mix(#00618d,#36e7ce,0.5+0.5*sin(a)),rough:0.2,
      film_weight:1.0,film_rough:0.08,film_normal:n,film_depth:vec3(0.21,0.04,0.02)}
  }
}
part experiment(ball:vec3){
  // A common displacement guide, not a rigid-body contact surface.
  mount stock.Neon(vec3(4.39,STOP-0.43,-0.08),vec3(0.88,0.022,0.01),#b58a50)
  for j in 0..15{
    let y=f32(j)*0.5+STOP
    let lenX=if j%2==0 {0.15} else {0.07}
    mount stock.Neon(vec3(3.32,y,-0.5),vec3(lenX,0.015,0.01),#86a3c5)
  }
  let sphere=vec3(4.39,0.0,0.0)+ball
  place Orb with Gold at transform(sphere,NO_ROTATION,vec3(0.43))
  for j in 0..12{
    let k=f32(j)/12.0
    mount stock.Neon(vec3(4.39,STOP*(1.0-k),-0.5),vec3(0.021,0.053,0.021),#b58a50)
  }
}
on view(_alpha){
  camera{eye:vec3(0.0,0.0,20.0),look:vec3(0.0),fov:28.072487deg,near:0.08,range:80.0}
  sun{dir:normalize(vec3(0.18,0.71,0.65)),color:vec3(1.42),ambient:0.66}
  grade{bloom:0.14,exposure:1.06,vignette:0.16}
  if ink_status==1 && ink_fit.w>0.0{
    let center=ink_fit.xy+ink_fit.zw*0.5
    let origin=vec3((center-vec2(0.5))*vec2(aspect,-1.0)*10.0,0.0)
    let scale=min(ink_fit.z*aspect,ink_fit.w)*0.75
    let ratio=ink_box.z*aspect/ink_box.w
    let width=min(6.9,4.9*ratio)
    mount experiment(bead.pos) at transform(origin,NO_ROTATION,vec3(scale))
    let tint=if scene==0 {#0ccfd8} else {#a770ff}
    let room=vec3(-1.0,0.0,0.0)
    let depth=width/ratio
    let turn=yaw(0.145*sin(elapsed*1.6))
    for i in 0..N{
      let point=ink[i]
      let h=noise.hash2(i,1)
      let local=vec3((point.xy-vec2(0.5))*vec2(width,-depth),(h-0.5)*0.82)
      let pos=room+turn*local+cloud[i].pos
      let size=0.048*(0.40+0.69*point.z)
      let color=mix(tint,#f4faff,h*h*0.35)
      let at=origin+pos*scale
      let extent=vec3(size,size,size*1.75)*scale
      let pose=transform(at,NO_ROTATION,extent)
      if finish==1{
        draw stock.Block with Brass at pose
      }else if finish==2{
        draw stock.Block with Crystal at pose tint vec4(1.0,1.0,1.0,2.0*extent.z)
      }else if finish==3{
        draw stock.Block with Ripple at pose tint vec4(1.0,1.0,1.0,elapsed)
      }else{
        mount stock.Neon(at,extent,color*(0.88+0.54*h))
      }
    }
  }
}
