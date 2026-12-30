// The same trial records drive the controls and the live state recognizer.
// Cell dimensions are in metres. The fins are surface detail on the envelope.
use field from "std/thermal"
use rules from "std/rules"
use stock from "std/stock"
use form from "std/form"
program "热的去向  /  HEAT FLOW" {tick_rate:60hz}
universe {adaptive:false}

struct Trial { lift:i32, slide:i32, ceramic:bool, isolate:bool }
const trials:[Trial]=[
  flush "贴合":(0,0,false,false),
  shift "错位":(0,32,false,false),
  gap "分离":(20,0,false,false),
  swap "换材":(0,0,true,false),
  barrier "隔热":(0,0,false,true)
]

input aspect=1.7777778 with {bind:"aspect"}
input lift=0 with {min:0,max:30,label:"抬高",unit:" mm"}
input slide=0 with {min:0,max:45,label:"左移",unit:" mm"}
input ceramic=false with {label:"低导热材料"}
input isolate=false with {label:"隔断接触传热"}
output scenario:i32= -1
output updates=0
output hot=0.0
output bottom=0.0
output top=0.0
output watts=0.0
output area=0.0
output pathToBase=0.0
output toAir=0.0
output inferredLaw=0
output inferredGain=0.0
output effectiveGain=0.0
output source=0
output kind=0
output status=0
output residual=0.0
output topPin=vec2(0.0)
output corePin=vec2(0.0)
output padPin=vec2(0.0)
output band=vec4(0.0)

network assembly(core:field.Cell,pad:field.Cell,sink:field.Cell,room:field.Bath,
                 power:f32,choice:rules.Choice){
  body core,pad,sink
  environment room
  inject core=power
  override (core,sink)=choice
  probe seam(core,sink)
  probe base(core,pad)
  probe direct(core,room)
  solve core,pad,sink,seam,base,direct
}

const CORE:field.Cell=field.Cell{lo:vec3(-0.025,-0.006,-0.025),hi:vec3(0.025,0.006,0.025),k:4.0}
const PAD:field.Cell=field.Cell{lo:vec3(-0.038,-0.022,-0.034),hi:vec3(0.038,-0.006,0.034),k:0.42}
const AIR:field.Bath=field.Bath{temperature:24.0,film:18.0,contact:0.0002}

fn sink()->field.Cell{
  let d=vec3(-f32(slide),f32(lift),0.0)*0.001
  return field.Cell{lo:vec3(-0.029,0.006,-0.025)+d,hi:vec3(0.029,0.034,0.025)+d,
    k:if ceramic{0.24}else{205.0}}
}
fn identify()->i32{
  for i in 0..len(trials){
    let t=trials[i]
    if t.lift==lift && t.slide==slide && t.ceramic==ceramic && t.isolate==isolate{return i}
  }
  return -1
}
@on_change fn measure(){
  let choice=if isolate{rules.disable()}else{rules.inherit()}
  let r=assembly(CORE,PAD,sink(),AIR,18.0,choice)
  status=r.status
  residual=r.residual
  if status!=0{return}
  hot=r.core
  bottom=r.pad
  top=r.sink
  watts=r.seam
  pathToBase=r.base
  toAir=r.direct
  inferredLaw=r.seam_info.law
  inferredGain=r.seam_info.automatic
  effectiveGain=r.seam_info.gain
  source=r.seam_info.source
  kind=r.seam_info.kind
  area=10000.0*r.seam_info.area
  scenario=identify()
  updates+=1
}

presentation {
  version:1,lang:"zh-CN",theme:"dark",brand:"热的去向    /    HEAT FLOW",subtitle:"接触传热实验",
  font:"Unori Sans 02",fonts:[
    {family:"Unori Sans 02",weight:500,src:"fonts/UnoriSans02-B.woff2"},
    {family:"Unori Sans 02",weight:550,src:"fonts/UnoriSans02-C.woff2"}],
  accent:#7ce1d1,foreground:#f5f6ee,background:#07111c,autoplay:true,loop:true,
  chapters:[{id:"lab",layout:"feature",title:"热量从哪里散去？",duration:180,
    kicker:"稳态实验    /    热源 18 W    ·    室温 24 °C",
    callouts:{notes:{bounds:"outputs.band",side:"right",gap:10}},
    nodes:[
      {id:"caption",kind:"text",flow:{keepUnits:true},rich:[
        {text:"接触面积 "},{text:"{outputs.area}",format:{decimals:1,suffix:" cm²"},weight:550,color:#ffb57f},
        {text:"    导入散热片 "},{text:"{outputs.watts}",format:{decimals:1,suffix:" W"},color:#7ce1d1,weight:550}]},
      {id:"presets",kind:"group",layout:"row",nodes:[
        for i in 0..len(trials){
          id:trials.names[i],kind:"action",label:trials.labels[i],action:"set",
          active:"outputs.scenario",equals:i,
          changes:{lift:trials[i].lift,slide:trials[i].slide,ceramic:trials[i].ceramic,isolate:trials[i].isolate}
        }
      ]},
      {id:"height",kind:"control",control:"lift"},
      {id:"overlap",kind:"control",control:"slide"},
      {id:"switches",kind:"group",layout:"grid",columns:2,narrow:2,nodes:[
        {id:"material",kind:"control",control:"ceramic"},
        {id:"block",kind:"control",control:"isolate"}]},
      {id:"levels",kind:"chart",title:"稳态温度",maxHeight:0.18,unit:"°C",type:"column",duration:0,format:{decimals:1},
        rows:[{key:"hot",label:"热源",value:"{outputs.hot}",color:#ff9c61},
          {key:"cold",label:"散热片",value:"{outputs.top}",color:#7ce1d1},
          {key:"base",label:"基座",value:"{outputs.bottom}",color:#b3c8ee}]},
      {id:"one",kind:"text",color:#7ce1d1,pin:{group:"notes",at:"outputs.topPin",key:"cold",chart:"levels"},
        rich:[{text:"散热片  "},{text:"{outputs.top}",format:{decimals:1,suffix:" °C"}}]},
      {id:"two",kind:"text",color:#ffae77,pin:{group:"notes",at:"outputs.corePin",key:"hot",chart:"levels"},
        rich:[{text:"热源  "},{text:"{outputs.hot}",format:{decimals:1,suffix:" °C"}}]},
      {id:"three",kind:"text",color:#b3c8ee,pin:{group:"notes",at:"outputs.padPin",key:"base",chart:"levels"},
        rich:[{text:"基座  "},{text:"{outputs.bottom}",format:{decimals:1,suffix:" °C"}}]}
    ]
  }]
}

fn tilt()->quat{return axis_angle(vec3(1.0,0.0,0.0),0.38)*yaw(-0.52)}
fn origin()->vec3{
  let uv=if aspect<1.0{vec2(0.3,0.84)}else{vec2(0.645,0.54)}
  return vec3((uv-vec2(0.5))*vec2(aspect,-1.0)*10.0,0.0)
}
fn zoom()->f32{
  if aspect<1.0{return min(22.0*aspect,15.0)}
  return min(22.0*aspect,43.0)
}
fn pin(c:field.Cell)->vec2{
  let p=origin()+tilt()*vec3(c.hi.x,0.5*(c.hi.y+c.lo.y),c.hi.z)*zoom()
  return vec2(0.5)+p.xy*vec2(1.0/aspect,-1.0)/(10.0-0.5*p.z)
}
@on_change fn annotate(){
  topPin=pin(sink())
  corePin=pin(CORE)
  padPin=pin(PAD)
  band=if aspect<1.0{vec4(0.53,0.77,0.45,0.15)}else{vec4(0.79,0.16,0.195,0.64)}
}
on start{measure();annotate()}
on tick(dt){measure();annotate()}

sky(d,lighting){
  if lighting{return mix(#202f43,#98afbb,saturate(0.5+0.5*d.y))}
  return mix(#050b16,#18374a,1.0-smoothstep(0.0,0.46,distance(d.xy,vec2(0.16,0.02))))
}
mesh Plate{form.bezel(translate(vec3(0.0)),vec3(1.0),0.11,0.046,8)}
mesh Fin{form.bezel(translate(vec3(0.0)),vec3(1.0),0.07,0.037,5)}
material Satin{
  surface(f){
    let brush=0.95+0.05*cos(79.0*f.local.z)
    return Surface{albedo:f.tint.xyz*brush,normal:f.normal,rough:0.33,metal:0.71,clearcoat:0.2}
  }
}
material Porcelain{
  surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal,rough:0.4,clearcoat:0.19}}
}
part assemblyView(c:field.Cell,temp:f32,pale:bool){
  let a=(PAD.lo+PAD.hi)*0.5
  let warm=mix(#ffc077,#ff4c20,saturate((temp-65.0)/115.0))
  place Plate with Satin at transform(a,NO_ROTATION,(PAD.hi-PAD.lo)*0.5) tint vec4(#7490af,1.0)
  place Plate with Satin at transform(vec3(0.0),NO_ROTATION,CORE.hi) tint vec4(warm,1.0)
  for i in 0..4{
    let x=if i%2==0{-0.033}else{0.033}
    let z=if i<2{-0.029}else{0.029}
    mount stock.Post(vec3(x,PAD.hi.y,z),0.0005,0.0024,#c6daec)
  }
  for i in 0..17{
    let x=f32(i-8)*0.0027
    mount stock.Neon(vec3(x,0.0,CORE.hi.z),vec3(0.00083,0.0037,0.00008),warm*1.55)
  }
  let m=(c.lo+c.hi)*0.5
  let h=(c.hi-c.lo)*0.5
  let foot=transform(vec3(m.x,c.lo.y+0.003,m.z),NO_ROTATION,vec3(h.x,0.003,h.z))
  if pale{place Plate with Porcelain at foot tint vec4(#cfd4cf,1.0)}
  else{place Plate with Satin at foot tint vec4(#57baa9,1.0)}
  for i in 0..17{
    let center=vec3(m.x+f32(i-8)*0.00343,m.y+0.003,m.z)
    let fin=transform(center,NO_ROTATION,vec3(0.001,h.y-0.003,h.z))
    if pale{place Fin with Porcelain at fin tint vec4(#dfe8e3,1.0)}
    else{place Fin with Satin at fin tint vec4(#79d9cf,1.0)}
  }
}
on view(t){
  camera{eye:vec3(0.0,0.0,20.0),look:vec3(0.0),fov:28.072487deg,near:0.08,range:80.0}
  sun{dir:normalize(vec3(0.39,0.87,0.63)),color:vec3(1.8),ambient:0.57}
  grade{bloom:0.065,exposure:1.04,vignette:0.16}
  mount assemblyView(sink(),hot,ceramic) at transform(origin(),tilt(),vec3(zoom()))
}
