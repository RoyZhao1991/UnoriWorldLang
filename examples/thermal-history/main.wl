// Temperatures start in equilibrium at 24 °C. Distances are in metres.
use heat from "std/solid"
use c from "std/contact"
use rules from "std/rules"
use stock from "std/stock"
program "余温   /   AFTERHEAT" {tick_rate:60hz}

network transient(heater:heat.Cell,sink:heat.Cell,room:heat.Bath,dt:f32,watts:f32,local:rules.Choice){
  body heater,sink
  environment room
  advance dt
  inject heater=watts
  override (heater,sink)=local
  probe seam(heater,sink)
  solve heater,sink,seam
}

input aspect:f32=1.7777778
input paused:bool=false
input spin:bool=true
input offset:i32=18
input raised:bool=false
input closed:bool=false
input off:bool=false

output hot:f32=24.0
output cold:f32=24.0
output area:f32=0.0
output flow:f32=0.0
output power:f32=0.0
output angle:f32=18.0
output ticks:i32=0
output status:i32=0
output fault:bool=false
output residual:f32=0.0
output conductance:f32=0.0
output automatic:f32=0.0
output priority:i32=0
output hotPin:vec2=vec2(0.0)
output coldPin:vec2=vec2(0.0)
output band:vec4=vec4(0.0)

const ROOM:f32=24.0
const BASE:vec2=vec2(ROOM)
const COUNT:i32=481
state history:[vec2;COUNT]=[BASE;COUNT]
state cursor:i32=0
state heaterCarry:f32=0.0
state sinkCarry:f32=0.0
state spinStep:i32=0
state gap:f32=0.0
output lag1:vec2=BASE
output lag2:vec2=BASE
output lag3:vec2=BASE
output lag4:vec2=BASE
output lag5:vec2=BASE
output lag6:vec2=BASE
output lag7:vec2=BASE
output lag8:vec2=BASE

presentation {
  version:1,lang:"zh-CN",theme:"dark",brand:"余温    /    HEAT LAB",subtitle:"琥珀色轮廓    /    接触面投影",
  accent:#ffb373,foreground:#f4f9ff,background:#051525,autoplay:true,loop:true,
  controls:{
    aspect:{bind:"aspect"},paused:{bind:"paused"},offset:{label:"角度偏移",min:0,max:180,unit:"°"},
    spin:{label:"旋转"},raised:{label:"抬起"},closed:{label:"隔热"},off:{label:"断电"}
  },
  chapters:[{id:"history",layout:"feature",duration:120,title:"断电后，还会升温吗？",kicker:"室温 24 °C   /   额定功率 18 W",
    callouts:{readings:{bounds:"outputs.band",side:"right",gap:12}},
    nodes:[
      {id:"caption",kind:"text",flow:{keepUnits:true,leading:1.55},rich:[
        {text:"接触 "},{id:"patch",text:"{outputs.area}",format:{decimals:2,suffix:" cm²"},weight:700,color:#ffcb95},
        {text:"，传热 "},
        {id:"rate",text:"{outputs.flow}",format:{decimals:2,suffix:" W"},weight:700,color:#74e6f3},{text:"。"}]},
      {id:"warning",kind:"text",if:"outputs.fault",color:#ffb373,text:"本步未解，保留上次温度。诊断码 {outputs.status}"},
      {id:"turn",kind:"control",control:"offset"},
      {id:"actions",kind:"group",layout:"grid",columns:2,narrow:2,nodes:[
        {id:"auto",kind:"control",control:"spin"},{id:"lift",kind:"control",control:"raised"},
        {id:"cut",kind:"control",control:"closed"},{id:"power",kind:"control",control:"off"}]},
      {id:"trace",kind:"chart",type:"line",title:"过去 8 秒的温度",unit:"°C",duration:0,
        maxHeight:0.244,labels:false,format:{decimals:1},
        series:[{key:"hot",label:"热源",color:#ff994f},{key:"cold",label:"散热片",color:#54ddea}],
        rows:[
          {key:"ago8",label:"−8 s",hot:"{outputs.lag8.0}",cold:"{outputs.lag8.1}"},
          {key:"ago7",label:"−7 s",hot:"{outputs.lag7.0}",cold:"{outputs.lag7.1}"},
          {key:"ago6",label:"−6 s",hot:"{outputs.lag6.0}",cold:"{outputs.lag6.1}"},
          {key:"ago5",label:"−5 s",hot:"{outputs.lag5.0}",cold:"{outputs.lag5.1}"},
          {key:"ago4",label:"−4 s",hot:"{outputs.lag4.0}",cold:"{outputs.lag4.1}"},
          {key:"ago3",label:"−3 s",hot:"{outputs.lag3.0}",cold:"{outputs.lag3.1}"},
          {key:"ago2",label:"−2 s",hot:"{outputs.lag2.0}",cold:"{outputs.lag2.1}"},
          {key:"ago1",label:"−1 s",hot:"{outputs.lag1.0}",cold:"{outputs.lag1.1}"},
          {key:"now",label:"现在",hot:"{outputs.hot}",cold:"{outputs.cold}"}
        ]},
      {id:"coldTag",kind:"text",pin:{group:"readings",at:"outputs.coldPin",key:"cold"},color:#6ee8f1,
        rich:[{text:"散热片  "},{id:"coldValue",text:"{outputs.cold}",format:{decimals:1,suffix:" °C"}},
          {text:"\n转角  "},{text:"{outputs.angle}",format:{decimals:0,suffix:"°"}}]},
      {id:"hotTag",kind:"text",pin:{group:"readings",at:"outputs.hotPin",key:"hot"},color:#ffaf6e,
        rich:[{text:"热源  "},{id:"hotValue",text:"{outputs.hot}",format:{decimals:1,suffix:" °C"}},
          {text:"\n输入  "},{text:"{outputs.power}",format:{decimals:0,suffix:" W"}}]}
    ]
  }]
}

fn sourceBox()->c.Box{
  let h=vec3(0.032,0.010,0.015)
  return c.Box{center:vec3(-0.006,-h.y,0.0),half:h}
}
fn sinkBox(turn:f32,rise:f32)->c.Box{
  let h=vec3(0.035,0.007,0.018)
  return c.Box{center:vec3(0.005,h.y+rise,0.0),half:h,rot:yaw(turn*1deg)}
}
fn ago(s:i32)->vec2{return history[(COUNT+cursor-s*60)%COUNT]}
fn record(){
  cursor=(cursor+1)%COUNT
  history[cursor]=vec2(hot,cold)
  lag1=ago(1)
  lag2=ago(2)
  lag3=ago(3)
  lag4=ago(4)
  lag5=ago(5)
  lag6=ago(6)
  lag7=ago(7)
  lag8=ago(8)
}
fn stepHeat(dt:f32){
  // At 60 Hz a 24-degree-per-second revolution lasts exactly 900 steps.
  let next=if spin {(spinStep+1)%900} else {spinStep}
  let raw=f32(next)/2.5+f32(offset)
  let turn=if raw>=360.0 {raw-360.0} else {raw}
  let rise=if raised {0.016} else {0.0}
  let a=heat.Cell{box:sourceBox(),k:6.0,capacity:2.8,previous:hot,carry:heaterCarry}
  let b=heat.Cell{box:sinkBox(turn,rise),k:180.0,capacity:8.0,previous:cold,carry:sinkCarry}
  let bath=heat.Bath{temperature:ROOM,film:22.0,contact:0.0009}
  let local=if closed {rules.disable()} else {rules.inherit()}
  let q=if off {0.0} else {18.0}
  let r=transient(a,b,bath,dt,q,local)
  status=r.status
  fault=status!=0
  residual=r.residual
  if status==0{
    spinStep=next
    angle=turn
    gap=rise
    power=q
    hot=r.heater
    cold=r.sink
    heaterCarry=r.heater_carry
    sinkCarry=r.sink_carry
    flow=r.seam
    area=10000.0*r.seam_info.area
    priority=r.seam_info.source
    conductance=r.seam_info.gain
    automatic=r.seam_info.automatic
    ticks+=1
    record()
  }
}

fn viewRot()->quat{return axis_angle(vec3(1.0,0.0,0.0),0.53)*yaw(-0.34)}
fn origin()->vec3{
  let uv=if aspect<1.05 {vec2(0.273,0.805)} else {vec2(0.643,0.505)}
  return vec3((uv-vec2(0.5))*vec2(aspect,-1.0)*10.0,0.0)
}
fn zoom()->f32{
  if aspect<1.05{return min(aspect*45.0,25.0)}
  return min(aspect*31.0,64.0)
}
fn project(b:c.Box,point:vec3)->vec2{
  let p=origin()+viewRot()*(b.center+b.rot*(b.half*point))*zoom()
  return vec2(0.5)+p.xy*vec2(1.0/aspect,-1.0)/(10.0-0.5*p.z)
}
fn placeTags(){
  hotPin=project(sourceBox(),vec3(-0.58,-0.77,1.0))
  coldPin=project(sinkBox(angle,gap),vec3(0.35,1.0,0.0))
  band=if aspect<1.05{vec4(0.54,0.702,0.44,0.207)}else{vec4(0.80,0.16,0.19,0.66)}
}
on start{placeTags()}
on tick(dt){
  if !paused{stepHeat(dt)}
  placeTags()
}

sky(d,lighting){
  if lighting{
    let strip=1.0-smoothstep(0.06,0.32,abs(d.x+0.35*d.y-0.27))
    return #354f6c+strip*#b2eaff*1.45
  }
  let glow=1.0-smoothstep(0.03,0.43,length(d.xy-vec2(0.15,-0.04)))
  return mix(#040b19,#133951,glow)
}
material Copper{
  surface(f){
    let p=f.local
    let seam=smoothstep(0.81,0.92,abs(p.y))
    let lane=0.5+0.5*cos(17.0*PI*p.x)
    let pattern=mix(0.10,0.46,smoothstep(0.78,0.9,lane))
    let warmth=f.tint.xyz
    return Surface{normal:f.normal,albedo:warmth*0.55,metal:0.57,rough:0.24,
      glow:warmth*(pattern+seam*1.6+0.22*f.tint.w)}
  }
}
// Display only. Lift a point on the bottom contact plane to the top
// by copying its local XZ coordinates. The thermal network owns the area.
fn outline(point:vec3,plate:c.Box,other:c.Box)->vec2{
  let bottom=vec3(point.x,-1.0,point.z)*plate.half
  let world=plate.center+plate.rot*bottom
  let q=conjugate(other.rot)*(world-other.center)
  let e=max(abs(q.xz)-other.half.xz,abs(bottom.xz)-plate.half.xz)
  let distanceToEdge=max(e.x,e.y)
  let line=1.0-smoothstep(0.00009,0.00042,abs(distanceToEdge))
  let inside=1.0-smoothstep(-0.00016,0.00016,distanceToEdge)
  return vec2(line,inside)
}
material Fins{
  surface(f){
    let p=f.local
    let phase=24.0*PI*p.x
    let ridges=smoothstep(-0.8,-0.3,cos(phase))
    let rim=smoothstep(0.91,0.96,abs(p.y))
    var patch=vec2(0.0)
    if p.y>0.999 && f.tint.w>=0.0{
      patch=outline(p,sinkBox(f.tint.w,0.0),sourceBox())
    }
    let mark=rim*(1.0-abs(f.normal.y))
    let contour=#ff9a36*(2.7*patch.x+0.14*patch.y)
    return Surface{normal:f.normal,albedo:f.tint.xyz*(0.15+0.78*ridges),metal:0.68,
      rough:0.24+0.35*(1.0-ridges),glow:contour+f.tint.xyz*(1.35*mark+0.095*ridges)}
  }
}
part dial(turn:f32){
  for i in 0..72{
    let a=f32(i)*5.0
    let tickYaw=yaw(a*1deg)
    let p=tickYaw*vec3(0.0,-0.021,0.047)
    let major=i%6==0
    let s=if major {0.0023} else {0.0010}
    let col=if major {#90c6dd} else {#426e8a}
    place stock.Block with stock.Lamp at transform(p,tickYaw,vec3(0.0003,0.00010,s)) tint vec4(col,1.0)
  }
  let r=yaw(turn*1deg)
  let at=r*vec3(0.0,-0.0205,0.047)
  place stock.Block with stock.Lamp at transform(at,r,vec3(0.00065,0.00015,0.0036)) tint vec4(#7cfafa*1.9,1.0)
}
on view(_alpha){
  camera{eye:vec3(0.0,0.0,20.0),look:vec3(0.0),fov:28.072487deg,near:0.08,range:80.0}
  sun{dir:normalize(vec3(-0.19,0.87,0.52)),color:vec3(1.68),ambient:0.65}
  grade{bloom:0.09,exposure:1.05,vignette:0.20}
  let q=viewRot()
  let z=zoom()
  let center=origin()
  let a=sourceBox()
  let b=sinkBox(angle,gap)
  let warm=mix(#ffa052,#ff4517,saturate((hot-ROOM)/50.0))
  let cool=mix(#2aa7c0,#b7e9d5,saturate((cold-ROOM)/50.0))
  draw stock.Block with Copper at transform(center+q*a.center*z,q*a.rot,a.half*z) tint vec4(warm,power/18.0)
  let contactAngle=if gap>0.0 {-1.0} else {angle}
  draw stock.Block with Fins at transform(center+q*b.center*z,q*b.rot,b.half*z) tint vec4(cool,contactAngle)
  mount dial(angle) at transform(center,q,vec3(z))
}
