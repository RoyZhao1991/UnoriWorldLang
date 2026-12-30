// The same two solids determine electrical and thermal contact.
// SI units. A resistive supply and a remote load are outside the thermal box.
use geo from "std/spatial"
use box from "std/contact"
use elec from "std/circuit"
use heat from "std/solid"
use rule from "std/rules"
use stock from "std/stock"
use form from "std/form"
program "岸电接点 / SHORE POWER" {tick_rate:60hz}
universe {adaptive:false}
const ROOM=22.0
const HALF=vec3(0.04,0.03,0.02)
const SHUNT=0.5

network supply(plug:elec.Cell,dock:elec.Cell,sea:elec.Bath,volts:f32,film:rule.Choice){
  body plug,dock
  environment sea
  fixed rail=volts
  link cable(rail,plug)=SHUNT
  override (plug,dock)=film
  probe contact(plug,dock)
  solve plug,dock,contact
}
network heating(a:heat.Cell,b:heat.Cell,air:heat.Bath,watts:f32){
  body a,b
  environment air
  advance tick
  retain a=ROOM,b=ROOM
  inject a=0.5*watts
  inject b=0.5*watts
  probe across(a,b)
  solve a,b,across
  publish inlet=a,outlet=b,thermalArea=across_info.area
}

input paused=false with {bind:"paused"}
input aspect=1.7777778 with {bind:"aspect"}
input slide=25 with {label:"错位",unit:"%",min:0,max:100}
input voltage=24 with {label:"电源",unit:" V",min:0,max:36}
input release=false with {label:"断开接点"}
input isolate=false with {label:"电绝缘膜"}
output amperes=0.0
output drop=0.0
output loss=0.0
output delivered=0.0
output peak=0.0
output area=0.0
output thermalArea=0.0
output inlet:f32=ROOM
output outlet:f32=ROOM
output origin=0
output flux=0.0
output pending=false
output status=0
output degree=22
output active=false
@choices("通电中","仅传热","已分离","电源关闭") output note=0
state phase=0.0
output updates=0
state shift=vec3(0.0)

fn pin(displacement:vec3)->box.Box{
  return box.Box{center:displacement,half:HALF}
}
fn fixedPin()->box.Box{return pin(vec3(-HALF.x,0.0,0.0))}
fn slider(offset:vec3)->box.Box{return pin(vec3(HALF.x,0.0,0.0)+offset)}
fn conductor(p:box.Box,load:f32=0.0)->elec.Cell{
  return elec.Cell{box:geo.Box{lo:p.center-p.half,hi:p.center+p.half},farads:0.0,shunt:load}
}
fn transfer(){
  let s=vec3(if release {0.032} else {0.0},(f32(slide)/100.0)*(2.0*HALF.y),0.0)
  let a=fixedPin()
  let b=slider(s)
  let film=if isolate {rule.disable()} else {rule.inherit()}
  let dc=supply(conductor(a),conductor(b,SHUNT),elec.Bath{potential:0.0,density:400.0},f32(voltage),film)
  status=dc.status
  if status!=0{return}
  let dv=dc.plug-dc.dock
  let dissipation=dc.contact*dv
  let air=heat.Bath{temperature:ROOM,film:28.0,contact:0.0006}
  let balance=heating(heat.mass(a,80.0,8.0),heat.mass(b,120.0,14.0),air,dissipation)
  status=balance.status
  if status!=0{return}
  shift=s
  updates+=1
  amperes=dc.contact
  area=dc.contact_info.area*10000.0
  origin=dc.contact_info.source
  drop=dv
  loss=dissipation
  delivered=dc.dock*amperes
  peak=f32(voltage*voltage)*SHUNT/8.0
  flux=balance.across
  active=amperes>0.0
  degree=i32(floor(max(inlet,outlet)+0.5))
  phase=fract(phase+amperes/240.0)
  note=if area<=0.0 {2} else {if isolate {1} else {if voltage==0 {3} else {0}}}
  record()
}
on tick(_dt){
  if !paused{transfer()}
  pending=status!=0
}

imprint dial[4096] from "meter.hot" profile field 512

presentation {
  version:1,lang:"zh-CN",theme:"dark",brand:"岸电接点    /    SHORE POWER",subtitle:"直流接点实验",
  font:"Unori Sans 02",fonts:[
    {family:"Unori Sans 02",weight:500,src:"fonts/UnoriSans02-B.woff2"},
    {family:"Unori Sans 02",weight:550,src:"fonts/UnoriSans02-C.woff2"}],
  accent:#8ceade,foreground:#fbf7ee,background:#07131b,autoplay:true,loop:true,
  chapters:[{id:"load",layout:"feature",kicker:"接触面积    ×    焦耳热",title:"接触越少，越热吗？",duration:180,
    nodes:[
      {id:"hint",kind:"text",text:"慢慢移开右端，找出接点发热功率的峰值。"},
      {id:"power",kind:"text",flow:{keepUnits:true},rich:[
        {text:"接触 "},{text:"{outputs.area}",format:{decimals:1,suffix:" cm²"}},
        {text:"    电流 "},{text:"{outputs.amperes}",format:{decimals:2,suffix:" A"},color:#8ceade,weight:550},
        {text:"    发热 "},{text:"{outputs.loss}",format:{decimals:2,suffix:" W"},color:#ffb373,weight:550}]},
      {id:"move",kind:"control",control:"slide"},
      {id:"sourceV",kind:"control",control:"voltage",label:"{values.voltage.label}  {values.voltage.min}–{values.voltage.max}{values.voltage.unit}"},
      {id:"actions",kind:"group",layout:"row",nodes:[
        {id:"gap",kind:"control",control:"release"},
        {id:"coating",kind:"control",control:"isolate"},
        {id:"restart",kind:"action",action:"reset",label:"重置"}]},
      {id:"meter",kind:"text",flow:{keepUnits:true},rich:[
        {text:"最高温度  "},{id:"hot",text:"{outputs.degree}",color:#ffb373,font:"Unori Sans 02",weight:550,reserveDigits:3},
        {text:" °C  ·  "},{text:"{outputs.note.label}"}]},
      {id:"temps",kind:"chart",type:"line",title:"接点两端温度",unit:"°C",labels:false,maxHeight:0.19,duration:0,
        history:{record:"record",every:1s,count:9,nowLabel:"现在"},
        format:{decimals:1},series:[{key:"inlet",label:"左端",color:#ffab64},{key:"outlet",label:"右端",color:#7ce0d9}]},
      {id:"error",kind:"text",if:"outputs.pending",text:"本步未解，保留上次读数。代码 {outputs.status}"}
    ]
  }]
}

const UNITS=40.0
const EXTENT:vec3=HALF*UNITS
const BRONZE=#da8558
const NICKEL=#b1c7ce
const DARK=#141f28
const CORAL=#ff9747
const ICE=#6effec

mesh Shell{form.bezel(translate(vec3(0.0)),EXTENT,0.13,0.058,8)}
mesh Frame{form.bezel(translate(vec3(0.0)),vec3(1.15,0.72,0.084),0.15,0.035,8)}
mesh Screen{form.bezel(translate(vec3(0.0)),vec3(1.045,0.615,0.056),0.102,0.026,8)}
mesh Fastener{form.rod(vec3(0.0),vec3(0.0,0.0,0.048),0.079,0.071,6)}
mesh Washer{form.band(0.0,0.12,0.018,0.045,32)}
mesh Lead{form.rod(vec3(-0.5,0.0,0.0),vec3(0.5,0.0,0.0),1.0,1.0,40)}
material Ceramic {
  surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal,rough:0.39,clearcoat:0.28}}
}
material Metal {
  surface(f){
    let m=f.tint.xyz
    let t=f.local.y+0.4*f.local.x
    let brushed=0.88+0.08*cos(18.0*t)+0.04*cos(95.0*f.local.y)
    return Surface{albedo:m*brushed,normal:f.normal,rough:0.31,metal:0.88,anisotropy:0.64,clearcoat:0.2,glow:m*0.09}
  }
}
uniform letterHeight:f32=1.0
material Display{
  surface(f){
    let d=sample_field(dial_field,512,f.uv).z*letterHeight
    let coverage=saturate(0.5+d/max(f.pixelSpan,0.00001))
    return Surface{albedo:#061019,normal:f.normal,glow:mix(#061019,CORAL*2.6,coverage),unlit:true}
  }
}

part bolt(center:vec3){
  place Washer with Metal at translate(center) tint vec4(#485863,1.0)
  place Fastener with Metal at translate(center) tint vec4(#c4cdd1,1.0)
  mount stock.Plate(center+vec3(0.0,0.0,0.049),vec3(0.046,0.011,0.002),#273442)
}
part sleeve(base:vec3,side:f32,metal:vec3){
  let axis=vec3(side,0.0,0.0)
  place Lead with Ceramic at transform(base+axis*0.6,NO_ROTATION,vec3(1.2,0.31,0.31)) tint vec4(DARK,1.0)
  place Lead with Metal at transform(base+axis*0.14,NO_ROTATION,vec3(0.31,0.58,0.58)) tint vec4(metal,1.0)
  for i in 0..6{
    let r=0.47-f32(i)*0.026
    place Lead with Ceramic at transform(base+axis*(0.34+0.108*f32(i)),NO_ROTATION,vec3(0.085,r,r)) tint vec4(#253748,1.0)
  }
  place Lead with Metal at transform(base+axis*1.17,NO_ROTATION,vec3(0.12,0.34,0.34)) tint vec4(metal,1.0)
}
part housing(body:box.Box,side:f32,base:vec3,temp:f32,travel:f32,powered:bool){
  let c=body.center*UNITS
  let h=body.half*UNITS
  let metal=mix(base,CORAL,smoothstep(ROOM,80.0,temp)*0.38)
  place Shell with Metal at translate(c) tint vec4(metal,1.0)
  let face=c+vec3(0.0,0.0,h.z)
  place Frame with Metal at translate(face) tint vec4(#52636e,1.0)
  place Screen with Ceramic at translate(face+vec3(0.0,0.0,0.085)) tint vec4(#08141e,1.0)
  mount sleeve(c+vec3(h.x*side,0.0,0.0),side,metal)
  for i in 0..4{
    let x=if i<2 {1.0} else {-1.0}
    let y=if i%2==0 {1.0} else {-1.0}
    mount bolt(face+vec3(x*(h.x-0.25),y*(h.y-0.25),0.018))
  }
  for i in 0..11{
    let x=f32(i-5)*0.185
    mount stock.Plate(face+vec3(x,-0.94,0.0),vec3(0.048,0.073,0.014),DARK)
    mount stock.Plate(c+vec3(x,h.y,0.0),vec3(0.036,0.042,0.58),metal*0.64)
  }
  mount stock.Plate(face+vec3(0.0,0.94,0.0),vec3(0.98,0.049,0.016),DARK)
  for i in 0..23{
    let x=f32(i-11)*0.084
    let v=1.0-smoothstep(0.012,0.23,abs((x+1.0)*0.5-travel))
    let strength=if powered {0.55+v*3.5} else {0.035}
    mount stock.Neon(face+vec3(x,0.94,0.018),vec3(0.034,0.022,0.003),ICE*strength)
  }
}
part connectors(h:f32,ratio:f32,offset:vec3,temp:vec2,travel:f32,powered:bool,watts:f32,overlap:f32,light:vec3){
  let left=fixedPin()
  let right=slider(offset)
  mount housing(left,-1.0,BRONZE,temp.x,travel,powered)
  mount housing(right,1.0,NICKEL,temp.y,travel,powered)
  let screen=vec3(0.0,0.0,EXTENT.z+0.143)
  place stock.Panel with Display at transform(left.center*UNITS+screen,NO_ROTATION,vec3(h*ratio,h,1.0))
  for i in 0..16{
    let k=f32(i)
    let tick=vec3((k-7.5)*0.112,0.0,0.0)
    let bar=right.center*UNITS+screen+tick
    let col=mix(ICE,CORAL,smoothstep(5.0,14.0,k))
    let level=0.045+1.85*saturate(16.0*watts-k)
    mount stock.Neon(bar,vec3(0.034,0.296+k*0.009,0.008),col*level)
  }
  if overlap>0.0{
    let seam=vec3(0.0,0.5*offset.y*UNITS,EXTENT.z+0.013)
    mount stock.Neon(seam,vec3(0.016,overlap,0.011),light)
  }
}
on view(_alpha){
  camera{eye:vec3(0.0,0.0,20.0),look:vec3(0.0),fov:28.072487deg,near:0.08,range:80.0}
  sun{dir:normalize(vec3(-0.27,0.75,0.66)),color:vec3(1.92,1.86,1.78),ambient:0.74}
  grade{bloom:0.11,exposure:1.08,vignette:0.19}
  // The complete rig has different proportions from its numeric display.
  let frame=layout_fit(2.0)
  if dial_status==1 && frame.w>0.0 && dial_box.w>0.0{
    let space=vec2(frame.z*aspect,frame.w)
    let center=frame.xy+0.5*frame.zw
    let origin=vec3((center-vec2(0.5))*vec2(aspect,-1.0)*10.0,0.0)
    let s=min(space.x*0.91,space.y*1.54)
    let turn=axis_angle(vec3(1.0,0.0,0.0),0.32)*yaw(-0.23)
    let offset=quat_rotate(turn,shift*0.5*UNITS)
    let h=min(1.16,1.82*dial_box.w/(dial_box.z*aspect))
    letterHeight=h*s
    let watts=if peak>0.0 {loss/peak} else {0.0}
    let ratio=dial_box.z*aspect/dial_box.w
    let overlap=if area>0.0 {EXTENT.y-shift.y*0.5*UNITS} else {0.0}
    let light=if note==1 {#8589ff} else {CORAL*(0.15+loss*0.11)}
    mount connectors(h,ratio,shift,vec2(inlet,outlet),phase,active,watts,overlap,light) at transform(origin-offset*s,turn,vec3(s))
  }
}
