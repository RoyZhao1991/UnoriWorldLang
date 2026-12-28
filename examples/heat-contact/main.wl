// All thermal cells and their rendered solids share the same extents, in metres.
use field from "std/thermal"
use rules from "std/rules"
use stock from "std/stock"
program "相接的瞬间   /   CONTACT" {tick_rate:60hz}

network assembly(core:field.Cell,pad:field.Cell,sink:field.Cell,room:field.Bath,
                 watts:f32,localRule:rules.Choice){
  body core,pad,sink
  environment room
  inject core=watts
  override (core,sink)=localRule
  probe seam(core,sink)
  probe intoPad(core,pad)
  probe direct(core,room)
  solve core,pad,sink,seam,intoPad,direct
}

input lift:i32=0
input slide:i32=0
input ceramic:bool=false
input isolate:bool=false
input aspect:f32=1.7777778
output hot:f32=0.0
output bottom:f32=0.0
output top:f32=0.0
output watts:f32=0.0
output area:f32=0.0
output pathToBase:f32=0.0
output toAir:f32=0.0
output inferredLaw:i32=0
output inferredGain:f32=0.0
output effectiveGain:f32=0.0
output source:i32=0
output kind:i32=0
output status:i32=0
output residual:f32=0.0
output updates:i32=0
output topPin:vec2=vec2(0.0)
output corePin:vec2=vec2(0.0)
output padPin:vec2=vec2(0.0)
output band:vec4=vec4(0.0)

presentation {
  version:1,lang:"zh-CN",theme:"dark",brand:"热设计实验室   /   THERMAL LAB",subtitle:"03   接触与传热",
  accent:#ffa461,foreground:#f4f8f7,background:#06131f,autoplay:true,loop:true,
  controls:{
    aspect:{bind:"aspect"},
    lift:{min:0,max:30,label:"抬高散热片",unit:" mm"},
    slide:{min:0,max:45,label:"向左平移",unit:" mm"},
    ceramic:{label:"换成低导热材料"},isolate:{label:"隔断接触传热"}
  },
  chapters:[{id:"trial",title:"接触面有多重要？",kicker:"稳态实验   /   热源 18 W   ·   室温 24 °C",layout:"feature",duration:42,
    callouts:{notes:{bounds:"outputs.band",side:"right",gap:10}},
    nodes:[
      {id:"caption",kind:"text",flow:{keepUnits:true,balance:true},rich:[
        {text:"接触面积 "},{text:"{outputs.area}",format:{decimals:1,suffix:" cm²"},weight:720,color:#ffe2b5},
        {text:"，散热片从热源接收 "},{text:"{outputs.watts}",format:{decimals:1,suffix:" W"},color:#60e3ea,weight:730},{text:"。"}]},
      {id:"gap",kind:"control",control:"lift"},
      {id:"horizontal",kind:"control",control:"slide"},
      {id:"switches",kind:"group",layout:"row",nodes:[
        {id:"swap",kind:"control",control:"ceramic"},
        {id:"block",kind:"control",control:"isolate"}]},
      {id:"levels",kind:"chart",title:"稳态温度",maxHeight:0.246,unit:"°C",type:"column",duration:0,format:{decimals:1},
        rows:[{key:"hot",label:"热源",value:"{outputs.hot}",color:#ff9b5b},
          {key:"cold",label:"散热片",value:"{outputs.top}",color:#58dce6},
          {key:"base",label:"基座",value:"{outputs.bottom}",color:#b7c9ed}]},
      {id:"one",kind:"text",color:#5fe3ec,pin:{group:"notes",at:"outputs.topPin",key:"cold",chart:"levels"},
        rich:[{text:"散热片  "},{text:"{outputs.top}",format:{decimals:1,suffix:" °C"}}]},
      {id:"two",kind:"text",color:#ffac71,pin:{group:"notes",at:"outputs.corePin",key:"hot",chart:"levels"},
        rich:[{text:"热源  "},{text:"{outputs.hot}",format:{decimals:1,suffix:" °C"}}]},
      {id:"three",kind:"text",color:#c0d6ff,pin:{group:"notes",at:"outputs.padPin",key:"base",chart:"levels"},
        rich:[{text:"基座  "},{text:"{outputs.bottom}",format:{decimals:1,suffix:" °C"}}]}
    ]}
  ]
}
fn heater()->field.Cell{
  return field.Cell{lo:vec3(-0.025,-0.006,-0.025),hi:vec3(0.025,0.006,0.025),k:4.0}
}
fn foot()->field.Cell{
  return field.Cell{lo:vec3(-0.038,-0.022,-0.034),hi:vec3(0.038,-0.006,0.034),k:0.42}
}
fn radiator()->field.Cell{
  let d=vec3(-f32(slide),f32(lift),0.0)*0.001
  return field.Cell{lo:vec3(-0.029,0.006,-0.025)+d,hi:vec3(0.029,0.034,0.025)+d,
    k:if ceramic{0.24}else{205.0}}
}
@on_change fn measure(){
  let room=field.Bath{temperature:24.0,film:18.0,contact:0.0002}
  let local=if isolate{rules.disable()}else{rules.inherit()}
  let r=assembly(heater(),foot(),radiator(),room,18.0,local)
  updates+=1
  status=r.status
  residual=r.residual
  hot=r.core
  bottom=r.pad
  top=r.sink
  watts=r.seam
  pathToBase=r.intoPad
  toAir=r.direct
  area=10000.0*r.seam_info.area
  source=r.seam_info.source
  inferredLaw=r.seam_info.law
  inferredGain=r.seam_info.automatic
  effectiveGain=r.seam_info.gain
  kind=r.seam_info.kind
}

fn tilt()->quat{return axis_angle(vec3(1.0,0.0,0.0),0.36)*yaw(-0.47)}
fn origin()->vec3{
  let uv=if aspect<1.0{vec2(0.30,0.832)}else{vec2(0.643,0.538)}
  return vec3((uv-vec2(0.5))*vec2(aspect,-1.0)*10.0,0.0)
}
fn zoom()->f32{
  if aspect<1.0{return min(22.0*aspect,15.0)}
  return min(22.0*aspect,43.0)
}
fn pin(c:field.Cell)->vec2{
  let corner=vec3(c.hi.x,0.5*(c.hi.y+c.lo.y),c.hi.z)
  let p=origin()+tilt()*corner*zoom()
  return vec2(0.5)+p.xy*vec2(1.0/aspect,-1.0)/(10.0-0.5*p.z)
}
@on_change fn annotate(){
  topPin=pin(radiator())
  corePin=pin(heater())
  padPin=pin(foot())
  band=if aspect<1.0{vec4(0.53,0.719,0.45,0.2)}else{vec4(0.79,0.16,0.19,0.64)}
}
on start{measure();annotate()}
on tick(dt){measure();annotate()}

sky(d,lighting){
  if lighting{return #364b5b}
  return mix(#030c18,#163849,1.0-smoothstep(0.0,0.46,distance(d.xy,vec2(0.16,0.02))))
}
part moduleBlock(c:field.Cell,color:vec3,glow:vec3){
  let p=(c.hi+c.lo)*0.5
  let h=(c.hi-c.lo)*0.5
  mount stock.Plate(p,h,color)
  for j in 0..2{
    let y=p.y+f32(2*j-1)*(h.y-0.00055)
    mount stock.Neon(vec3(p.x,y,c.hi.z),vec3(h.x,0.00025,0.00014),glow)
    mount stock.Neon(vec3(c.hi.x,y,p.z),vec3(0.00015,0.00025,h.z),glow)
  }
}
part rig(c:field.Cell,temp:f32,pale:bool){
  let a=heater()
  let b=foot()
  let warmth=mix(#ffb757,#ff4c1c,saturate((temp-65.0)/115.0))
  let cool=if pale{#87b2bd}else{#3799a6}
  mount moduleBlock(b,#455977,#7e9aba*0.74)
  mount moduleBlock(a,warmth*0.69,warmth*2.8)
  mount moduleBlock(c,cool,#70e9f4*1.4)
  for i in 0..31{
    let x=c.lo.x+0.002+f32(i)*0.0018
    mount stock.Neon(vec3(x,c.hi.y,0.0),vec3(0.00026,0.00012,0.0235),cool*0.35)
    mount stock.Neon(vec3(x,0.5*(c.hi.y+c.lo.y),c.hi.z),vec3(0.00026,0.012,0.00013),cool*0.28)
  }
  for i in 0..14{
    mount stock.Neon(vec3(-0.02275+f32(i)*0.0035,0.0,0.025),vec3(0.00084,0.0039,0.00013),warmth*1.45)
  }
  for i in 0..4{
    let x=if i%2==0{-0.033}else{0.033}
    let z=if i<2{-0.029}else{0.029}
    mount stock.Post(vec3(x,b.hi.y,z),0.0004,0.0025,#b8cfed)
  }
}
on view(t){
  camera{eye:vec3(0.0,0.0,20.0),look:vec3(0.0),fov:28.072487deg,near:0.08,range:80.0}
  sun{dir:normalize(vec3(0.39,0.87,0.63)),color:vec3(1.8),ambient:0.57}
  grade{bloom:0.065,exposure:1.04,vignette:0.16}
  mount rig(radiator(),hot,ceramic) at transform(origin(),tilt(),vec3(zoom()))
}
