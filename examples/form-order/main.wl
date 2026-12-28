// 形态与秩序  •  A live study in two materials
// The thermal cells are in SI units. The moving type is a visualization.
// It has its own law, independent of the two thermal capacities.
use heat from "std/solid"
use c from "std/contact"
use rules from "std/rules"
use motion from "std/motion"
use stock from "std/stock"
use form from "std/form"
use noise from "std/noise"
program "形态与秩序" {tick_rate:60hz}
universe {adaptive:false}

const N:i32=12288
const ROOM:f32=24.0
const GRAVITY:vec3=vec3(0.0,-9.81,0.0)
const REST:motion.Point=motion.Point{pos:vec3(0.0)}
input aspect:f32=1.7777778
input paused:bool=false
input lift:f32=1.6
input finish:i32=0
input gap:bool=false
output hot:f32=ROOM
output cold:f32=ROOM
output flow:f32=0.0
output area:f32=0.0
output status:i32=0
output fault:bool=false
output degree:i32=24
output force:f32=0.0
output reference:f32= -9.81
output excursion:f32=0.0
output ballY:f32=0.0
output wide:bool=true
output power:f32=16.0
output flight:i32= -1
output mode:i32=3
output beat:i32=0
output coating:f32=0.0
state lastLift:f32=1.6
state points:[motion.Point;N]=[REST;N]
imprint shape[N] from "copy.shape" fit
imprint order[N] from "copy.order"
imprint figure[N] from "reading.value" morph 480ms

network transfer(source:heat.Cell,plate:heat.Cell,air:heat.Bath,watts:f32){
  body source,plate
  environment air
  advance tick
  retain source=ROOM,plate=ROOM
  inject source=watts
  probe across(source,plate)
  solve source,plate,across
  publish hot=source,cold=plate,flow=across,area=across_info.area
}

presentation {
  version:1,lang:"zh-CN",brand:"字  场    /    GLYPH LAB",subtitle:"01    —    热与运动",
  theme:"dark",accent:#a0e4db,foreground:#f8f6ee,background:#061020,autoplay:true,loop:true,
  controls:{aspect:{bind:"aspect"},paused:{bind:"paused"},
    lift:{label:"上升加速度",min:0.4,max:3.2,unit:" m/s²"},
    finish:{label:"表面",min:0,max:3},gap:{label:"移开散热片"}},
  chapters:[{id:"cycle",duration:24,layout:"feature",kicker:"12,288  PARTICLES    /    24 s",title:"形态与秩序",
    nodes:[
      {id:"copy",kind:"text",flow:{leading:1.55},rich:[
        {text:"「"},{id:"shape",text:"形",font:"Songti SC, STSong, serif",weight:800,color:#ffc47a},
        {text:"」散开，聚成「"},{id:"order",text:"序",font:"PingFang SC, sans-serif",weight:800,color:#91eee8},
        {text:"」，再化作热源读数。"}]},
      {id:"finish",kind:"group",layout:"row",nodes:[
        {id:"auto",kind:"action",action:"set",changes:{finish:0},active:"values.finish",equals:0,label:"自动"},
        {id:"alloy",kind:"action",action:"set",changes:{finish:1},active:"values.finish",equals:1,label:"金属"},
        {id:"quartz",kind:"action",action:"set",changes:{finish:2},active:"values.finish",equals:2,label:"玻璃"},
        {id:"wave",kind:"action",action:"set",changes:{finish:3},active:"values.finish",equals:3,label:"水纹"}
      ]},
      {id:"accel",kind:"control",control:"lift",step:0.1},
      {id:"reading",kind:"text",flow:{keepUnits:true},rich:[
        {text:"热源  "},{id:"value",text:"{outputs.degree}",font:"Helvetica Neue, Arial, sans-serif",weight:700,color:#ffc47a,reserveDigits:2},
        {text:" °C     "},{text:"散热片  "},{text:"{outputs.cold}",format:{decimals:1,suffix:" °C"},color:#91eee8,weight:600}]},
      {id:"trace",kind:"chart",if:"outputs.wide",type:"line",title:"近 8 秒温度",unit:"°C",duration:0,
        maxHeight:0.2,labels:false,format:{decimals:1},
        series:[{key:"hot",label:"热源",color:#ffb869},{key:"cold",label:"散热片",color:#71e5dd}],
        history:{record:"record",every:1s,count:9,nowLabel:"现在"}},
      {id:"bottom",kind:"group",layout:"row",nodes:[
        {id:"contact",kind:"control",control:"gap"},
        {id:"heating",kind:"text",color:#ffc47a,rich:[{text:"输入 "},{text:"{outputs.power}",format:{decimals:0,suffix:" W"}}]}]},
      {id:"error",kind:"text",if:"outputs.fault",text:"本步未解，保留上次读数。代码 {outputs.status}"}
    ]}]
}

// Two touching faces, with a switchable gap. The network infers the
// interface, its area and the exposed area of each cell on every change.
fn heatStep(){
  let h=vec3(0.03,0.008,0.02)
  let liftY=if gap {0.016} else {0.0}
  let a=heat.mass(c.Box{center:vec3(0.0,-h.y,0.0),half:h},6.0,2.8)
  let b=heat.mass(c.Box{center:vec3(0.0,h.y+liftY,0.0),half:h},180.0,8.0)
  power=if beat<540 {16.0} else {0.0}
  let r=transfer(a,b,heat.Bath{temperature:ROOM,film:44.0,contact:0.0009},power)
  status=r.status
  fault=status!=0
  if !fault{
    degree=i32(floor(hot+0.5))
    record()
  }
}
fn fly(dt:f32){
  // A control change launches one flight. Further changes steer it.
  if flight>=0{flight+=1}
  if flight>=225{flight= -1}
  if flight<0 && (beat==300 || lift!=lastLift){flight=0}
  // Renew lift during free fall or capture without resetting velocity.
  if flight>=80 && lift!=lastLift{flight=1}
  lastLift=lift
  let release=flight>=0
  let off=rules.release()
  let pin=rules.Vector{active:!release,value:vec3(0.0)}
  // Release the override before the guide takes over. Preserve momentum.
  let rise=rules.Vector{active:release && flight<80,value:vec3(0.0,lift,0.0)}
  let thrust=rules.resolve3(GRAVITY,off,rise,pin)
  let earth=rules.resolve3(GRAVITY,off,off,off)
  mode=thrust.source
  force=thrust.value.y
  reference=earth.value.y
  // The small sphere falls under gravity. Each drop starts at rest.
  // Elastic bounce after 1 s, exact parabolic arcs on both sides.
  let since=f32(beat%120)/60.0
  let fall=min(since,2.0-since)
  ballY=0.5*earth.value.y*fall*fall
  excursion=0.0
  if release{
    let pull=smoothstep(1.62,3.48,f32(flight)/60.0)
    for i in 0..N{
      var p=points[i]
      if flight==0{
        let angle=noise.hash2(i,9)*6.283185
        let speed=0.45+noise.hash2(i,8)*1.65
        p.velocity=vec3(speed*cos(angle),noise.hash2(i,5)*1.55-0.85,speed*sin(angle))
      }
      let next=motion.guide(p,vec3(0.0),vec3(0.0),thrust.value,pull,6.0,dt)
      points[i]=next
      excursion=max(excursion,dot(next.pos,next.pos))
    }
    excursion=sqrt(excursion)
  }
}
fn look(t:f32)->f32{
  if finish!=0{return f32(finish-1)}
  return smoothstep(2.2,4.6,t)+smoothstep(10.4,12.9,t)-2.0*smoothstep(20.5,23.3,t)
}
on tick(dt){
  let t=f32(beat)/60.0
  if !paused{
    heatStep()
    fly(dt)
    beat=(beat+1)%1440
  }
  let target=look(t)
  coating=if paused {target} else {coating+clamp(target-coating,-dt*1.9,dt*1.9)}
  wide=aspect>1.1
}

// A halo and a polished reference bead occupy different depth planes.
mesh Halo{
  form.loopTube(vec3(0.0),vec3(3.65,0.0,0.0),vec3(0.0,3.65,0.0),0.009,0.001)
  seal()
}
mesh Orb{
  var last= -1
  for j in 0..33{
    let a=f32(j)*PI/32.0
    last=form.turn(last,vec2(-cos(a),max(0.0001,sin(a))),64)
  }
  seal()
}
material Metal{
  surface(f){
    let uv=f.world.xy
    let wave=sin(4.7*uv.y-1.2*uv.x+f.tint.w)
    let n=normalize(f.normal+vec3(0.11*f.local.x,0.2*wave,0.0))
    let trace=smoothstep(0.84,0.995,wave)
    return Surface{albedo:f.tint.xyz,metal:0.96,normal:n,rough:0.17,clearcoat:0.47,
      anisotropy:0.3,glow:f.tint.xyz*(0.13+0.35*trace)}
  }
}
material Glass medium{
  surface(f){
    let n=normalize(f.normal+vec3(f.local.xy*0.58,0.0))
    return Medium{normal:n,ior:1.52,thickness:f.tint.w,rough:0.045,
      absorption:vec3(9.6,1.6,0.43),scattering:vec3(3.3,12.0,17.0)}
  }
}
material Liquid{
  surface(f){
    let a=2.6*f.world.x+4.5*f.world.y+f.tint.w*2.8
    let b=1.9*f.world.x-3.7*f.world.y+f.tint.w*1.7
    let n=normalize(f.normal+vec3(0.25*cos(a)+0.3*sin(b),0.36*cos(b)+0.22*sin(a),0.0))
    let color=mix(#096087,#3be3be,0.5+0.5*cos(a))
    return Surface{normal:n,albedo:color,metal:0.46,rough:0.17,glow:color*0.24,
      film_weight:1.0,film_rough:0.06,film_normal:n,film_depth:vec3(0.18,0.038,0.02)}
  }
}
sky(d,lighting){
  if lighting{
    let key=1.0-smoothstep(0.05,0.24,abs(d.y-0.21*d.x-0.16))
    let side=1.0-smoothstep(0.04,0.15,abs(d.x+0.42))
    return #516880+#ffeed5*key*3.5+#aeecff*side*2.7
  }
  let p=d.xy-vec2(0.17,0.02)
  let glow=exp(-18.0*dot(p,p))
  let mist=exp(-48.0*dot(p+vec2(-0.1,0.15),p+vec2(-0.1,0.15)))
  return #030917+#103357*glow+#083f4b*mist
}
part instrument(t:f32,fall:f32){
  let z=vec3(0.0,0.0,1.0)
  let axis=vec3(1.0,0.0,0.0)
  place Halo with stock.Lamp at transform(vec3(0.0,0.0,-0.98),NO_ROTATION,vec3(1.0)) tint vec4(#2d6277,1.0)
  place Halo with stock.Lamp at transform(vec3(0.0),axis_angle(z,0.32+0.17*sin(t*TAU/12.0))*axis_angle(axis,1.39),vec3(1.09)) tint vec4(#548994,1.0)
  for j in 0..120{
    let angle=TAU*f32(j)/120.0
    let u=vec3(cos(angle),sin(angle),0.0)
    let v=if j%10==0 {1.0} else {0.0}
    let pulse=pow(max(0.0,cos(angle+t*TAU/12.0)),18.0)
    let col=mix(#31516b,#b7e8eb,v*0.72+pulse*0.7)
    place stock.Block with stock.Lamp at transform(u*3.89-z*1.0,axis_angle(z,angle),vec3(0.024+0.078*v,0.011,0.01)) tint vec4(col,1.0)
  }
  let path=vec3(4.34,2.4525,0.02)
  for j in 0..11{
    let y=0.4905*f32(j)
    let dash=if j%5==0 {0.093} else {0.036}
    mount stock.Neon(path+vec3(0.11,-y,0.0),vec3(dash,0.009,0.008),#cf9660)
  }
  mount stock.Neon(path-vec3(0.0,2.4525,0.0),vec3(0.008,2.4525,0.008),#876e54)
  mount stock.Neon(path-vec3(0.0,5.125,0.0),vec3(0.28,0.021,0.02),#ffb561)
  place Orb with Metal at transform(path+vec3(0.0,fall,0.0),NO_ROTATION,vec3(0.22)) tint vec4(#ff9c33,t)
}
on view(alpha){
  camera{eye:vec3(0.0,0.0,20.0),look:vec3(0.0),fov:28.072487deg,near:0.08,range:80.0}
  sun{dir:normalize(vec3(0.44,0.72,0.67)),color:vec3(1.72),ambient:0.72}
  grade{bloom:0.19,exposure:1.09,vignette:0.19}
  if shape_status==1 && order_status==1 && figure_status==1 && shape_fit.w>0.0{
    let t=(f32(beat)+if paused {0.0} else {alpha})/60.0
    // The text column ends at the left constraint in a wide layout.
    let right=if aspect>1.1 {max(0.95,shape_fit.x+shape_fit.z)} else {shape_fit.x+shape_fit.z}
    let span=vec2((right-shape_fit.x)*aspect,shape_fit.w)
    let aim=vec2((shape_fit.x+right)*0.5,shape_fit.y+shape_fit.w*0.5)
    let origin=vec3((aim-vec2(0.5))*vec2(aspect,-1.0)*10.0,0.0)
    let scale=min(span.x,span.y)*1.02
    let center=origin-vec3(0.26*scale,0.0,0.0)
    mount instrument(t,ballY) at transform(center,NO_ROTATION,vec3(scale))
    let yawWord=yaw(0.19*cos(t*TAU/8.0))
    let mixWord=smoothstep(5.2,8.28,t)
    let stream=smoothstep(12.1,14.4,t)-smoothstep(15.2,17.4,t)
    let number=smoothstep(14.5,17.2,t)
    let close=smoothstep(20.4,23.64,t)
    for i in 0..N{
      let u=noise.hash2(i,1)
      let v=noise.hash2(i,2)
      let h=noise.hash2(i,3)
      let z=(h-0.5)*0.48
      let first=(shape[i].xy-vec2(0.5))*vec2(5.5,-6.2)
      let second=(order[i].xy-vec2(0.5))*vec2(5.24,-6.32)
      let measure=(figure[i].xy-vec2(0.5))*vec2(6.02,-6.35)
      let xy=mix(mix(mix(first,second,mixWord),measure,number),first,close)
      let turn=TAU*u+t*0.78
      let volume=0.23*(v-0.5)
      let ring=2.35+0.52*cos(3.0*turn+0.6*t)+volume
      let knot=vec3(ring*cos(turn),ring*sin(turn),0.9*sin(3.0*turn+0.6*t)+z)
      let bend=sin(close*PI)*vec3(cos(turn),sin(turn),h-0.5)
      let body=mix(vec3(xy,z),knot,stream)+bend
      let floatY=0.083*sin(t*TAU/4.0)
      let loose=points[i].pos
      let halo=0.72*smoothstep(0.0,1.9,excursion)
      let plume=loose*vec3(0.81,0.72,1.0)
      let moving=yawWord*body+plume+vec3(0.0,floatY,0.0)
      let pos=moving/(1.0+halo*max(0.0,length(moving)-3.3)*0.29)
      let s=0.0235*(0.72+0.62*u)*(1.0-0.37*stream)*scale
      let ext=vec3(s,s,1.85*s)
      let pose=transform(center+pos*scale,yawWord,ext)
      let selector=0.22*(0.5+xy.x*0.15)+0.78*v
      if coating<selector{
        let gold=mix(#c56822,#ffebae,0.21+0.79*h)
        draw stock.Block with Metal at pose tint vec4(gold,t*TAU/6.0)
      }else if coating<1.0+selector{
        draw stock.Block with Glass at pose tint vec4(1.0,1.0,1.0,2.0*ext.z)
      }else{
        draw stock.Block with Liquid at pose tint vec4(1.0,1.0,1.0,t)
      }
    }
  }
}
