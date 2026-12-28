// Three 1 F cells. Distances in metres, density in S/m². No external current.
use e from "std/circuit"
use geo from "std/spatial"
use r from "std/rules"
use stock from "std/stock"
program "电荷接力   /   CHARGE RELAY" {tick_rate:60hz}

network relay(left:e.Cell,gate:e.Cell,right:e.Cell,ground:e.Bath,contact:r.Choice){
  body left,gate,right
  environment ground
  advance tick
  retain left=6.0,gate=0.0,right=0.0
  override (gate,right)=contact
  probe incoming(left,gate)
  probe outgoing(gate,right)
  solve left,gate,right,incoming,outgoing
  publish leftV=left,midV=gate,rightV=right,inputA=incoming,current=outgoing
  publish area=outgoing_info.area,gain=outgoing_info.gain,automatic=outgoing_info.automatic
  publish source=outgoing_info.source,kind=outgoing_info.kind,normal=outgoing_info.normal
}

input aspect:f32=1.7777778
input paused:bool=false
input pull:bool=false
input insulate:bool=false
input offset:i32=0

output leftV:f32=6.0
output midV:f32=0.0
output rightV:f32=0.0
output charge:f32=6.0
output inputA:f32=0.0
output current:f32=0.0
output area:f32=0.0
output gain:f32=0.0
output automatic:f32=0.0
output source:i32=1
output kind:i32=0
output normal:i32=0
output status:i32=0
output ticks:i32=0
output phase:i32=0
output leftPin:vec2=vec2(0.0)
output midPin:vec2=vec2(0.0)
output rightPin:vec2=vec2(0.0)
output band:vec4=vec4(0.0)
state gap:f32=0.25
state slide:f32=0.0

presentation {
  version:1,lang:"zh-CN",theme:"dark",brand:"电荷接力    /    CHARGE RELAY",subtitle:"三只电容   ·   各 1 F",
  accent:#8ef2bf,foreground:#f3fcff,background:#07121c,autoplay:true,loop:true,
  controls:{aspect:{bind:"aspect"},paused:{bind:"paused"},pull:{label:"拉开"},
    insulate:{label:"绝缘"},offset:{label:"右端错位",min:0,max:100,unit:"%"}},
  chapters:[{id:"bench",layout:"feature",duration:120,title:"六库仑，怎么分？",kicker:"电容实验   /   无外部电流",
    callouts:{meters:{side:"right",bounds:"outputs.band",gap:9}},
    nodes:[
      {id:"wait",kind:"text",if:"outputs.phase",equals:0,text:"先接通左端和中继。第 3 秒，右端合上。"},
      {id:"open",kind:"text",if:"outputs.phase",equals:1,text:"右端已拉开，保留分离时的电荷。"},
      {id:"edge",kind:"text",if:"outputs.phase",equals:2,text:"只剩一条棱相碰，接触面积为零。"},
      {id:"film",kind:"text",if:"outputs.phase",equals:3,text:"两面贴合，绝缘层却挡住了电流。"},
      {id:"flow",kind:"text",if:"outputs.phase",equals:4,text:"接触面积不变时，压差越小，电流越弱。"},
      {id:"end",kind:"text",if:"outputs.phase",equals:5,text:"三端各约 2 V，电流趋于零。重放试试错位。"},
      {id:"issue",kind:"text",if:"outputs.phase",equals:6,text:"本步未解，保留上次电荷。诊断码 {outputs.status}"},
      {id:"precision",kind:"text",if:"outputs.phase",equals:7,text:"精度不足，电流平衡未决。保留上次值（{outputs.status}）。"},
      {id:"readout",kind:"text",flow:{keepUnits:true},rich:[
        {text:"总电荷 "},{id:"sum",text:"{outputs.charge}",format:{decimals:2,suffix:" C"},color:#ffc277,weight:700},
        {text:"  ·  接触 "},{id:"patch",text:"{outputs.area}",format:{decimals:2,suffix:" m²"}},
        {text:"  ·  右端 "},{id:"rate",text:"{outputs.current}",format:{decimals:2,suffix:" A"},color:#8ef2bf,weight:700}]},
      {id:"shift",kind:"control",control:"offset"},
      {id:"controls",kind:"group",layout:"row",nodes:[
        {id:"apart",kind:"control",control:"pull"},{id:"isolate",kind:"control",control:"insulate"},
        {id:"again",kind:"action",action:"reset",tone:"primary",label:"重放"}]},
      {id:"trace",kind:"chart",type:"line",title:"过去 8 秒的电压",unit:"V",duration:0,
        labels:false,maxHeight:0.22,format:{decimals:2},
        history:{record:"record",every:1s,count:9,nowLabel:"现在"},
        series:[{key:"leftV",label:"左端",color:#ffb14f},{key:"midV",label:"中继",color:#b99dff},
          {key:"rightV",label:"右端",color:#6ef2c2}]},
      {id:"leftTag",kind:"text",pin:{group:"meters",at:"outputs.leftPin",key:"leftV"},color:#ffc277,
        rich:[{text:"左端   "},{text:"{outputs.leftV}",format:{decimals:2,suffix:" V"},weight:700}]},
      {id:"midTag",kind:"text",pin:{group:"meters",at:"outputs.midPin",key:"midV"},color:#cbb4ff,
        rich:[{text:"中继   "},{text:"{outputs.midV}",format:{decimals:2,suffix:" V"},weight:700}]},
      {id:"rightTag",kind:"text",pin:{group:"meters",at:"outputs.rightPin",key:"rightV"},color:#8ef2bf,
        rich:[{text:"右端   "},{text:"{outputs.rightV}",format:{decimals:2,suffix:" V"},weight:700}]}
    ]
  }]
}

// The solver, the meters and their leaders use the same physical boxes.
fn cell(x:f32,z:f32)->e.Cell{
  let box=geo.Box{lo:vec3(x,-1.0,z-0.25),hi:vec3(x+0.625,1.0,z+0.25)}
  return e.Cell{box:box,farads:1.0}
}
fn first()->e.Cell{return cell(-0.9375,0.0)}
fn middle()->e.Cell{return cell(-0.3125,0.0)}
fn last(dx:f32,dz:f32)->e.Cell{return cell(0.3125+dx,dz)}

fn stepRelay(){
  let step=ticks+1
  let dx=if pull {0.25} else {0.25*(1.0-smoothstep(144.0,180.0,f32(step)))}
  let dz=0.5*f32(offset)/100.0
  let a=first()
  let b=middle()
  let c=last(dx,dz)
  let bath=e.Bath{potential:0.0,density:1.0}
  let rule=if insulate {r.disable()} else {r.inherit()}
  status=relay(a,b,c,bath,rule).status
  if status==0{
    ticks=step
    gap=dx
    slide=dz
    charge=a.farads*leftV+b.farads*midV+c.farads*rightV
    if pull {phase=1}
    else if dx>0.0 {phase=0}
    else if area==0.0 {phase=2}
    else if gain==0.0 {phase=3}
    else if leftV-rightV>0.004 {phase=4}
    else {phase=5}
    record()
  } else {phase=if status==4 {7} else {6}}
}

fn rotation()->quat{return axis_angle(vec3(1.0,0.0,0.0),0.28)*yaw(-0.25)}
fn anchor()->vec3{
  let uv=if aspect<1.05 {vec2(0.27,0.803)} else {vec2(0.62,0.49)}
  return vec3((uv-vec2(0.5))*vec2(aspect,-1.0)*10.0,0.0)
}
fn scaleRig()->f32{
  if aspect<1.05{return min(1.85*aspect,0.92)}
  return min(1.31*aspect,2.84)
}
fn project(c:e.Cell,y:f32)->vec2{
  let b=c.box
  let p=anchor()+rotation()*vec3(b.hi.x-0.04,y,b.hi.z)*scaleRig()
  return vec2(0.5)+p.xy*vec2(1.0/aspect,-1.0)/(10.0-0.5*p.z)
}
fn annotate(){
  leftPin=project(first(),0.92)
  midPin=project(middle(),0.03)
  rightPin=project(last(gap,slide),-0.83)
  band=if aspect<1.05 {vec4(0.54,0.697,0.44,0.213)} else {vec4(0.80,0.16,0.19,0.66)}
}
on start{annotate()}
on tick(_dt){
  if !paused {stepRelay()}
  annotate()
}

sky(d,lighting){
  if lighting{
    let key=1.0-smoothstep(0.04,0.21,abs(d.x+0.4*d.y-0.28))
    let rim=1.0-smoothstep(0.05,0.20,abs(d.y-0.53))
    return #34586a+key*#f3eeff*1.6+rim*#abfff1
  }
  let p=d.xy-vec2(0.16,-0.01)
  let halo=1.0-smoothstep(0.04,0.42,length(p))
  let dotMask=1.0-smoothstep(0.025,0.085,length(fract(30.0*p)-vec2(0.5)))
  return mix(#040b16,#103143,halo)+#427c8f*(0.30*dotMask*halo)
}
material Meter{
  surface(f){
    let p=f.local
    let y=saturate(0.5+p.y/1.90)
    let level=1.0-smoothstep(f.tint.w-0.003,f.tint.w+0.003,y)
    let mark=1.0-smoothstep(0.35,0.45,abs(fract(24.0*y)-0.5))
    let roundness=1.0-0.60*p.x*p.x
    let lit=0.11+level*(1.1+0.6*y)+1.65*(1.0-smoothstep(0.004,0.014,abs(y-f.tint.w)))
    let edge=smoothstep(0.89,0.99,abs(p.x))
    return Surface{albedo:#0d1d2c,normal:f.normal,metal:0.55,rough:0.18,
      glow:f.tint.xyz*(mark*lit*roundness+0.13*edge)}
  }
}
part module(c:e.Cell,v:f32,col:vec3,index:i32){
  let b=c.box
  let pos=(b.hi+b.lo)*0.5
  let face=pos+vec3(0.0,0.0,0.25)
  mount stock.Plate(pos,(b.hi-b.lo)*0.5,#354456)
  mount stock.Plate(face,vec3(0.297,0.988,0.013),#091926)
  mount stock.Plate(face+vec3(0.0,0.0,0.026),vec3(0.205,0.837,0.026),#516678)
  place stock.Block with Meter at transform(face+vec3(0.0,0.0,0.055),NO_ROTATION,vec3(0.182,0.80,0.019)) tint vec4(col,v/6.0)
  for i in 0..7{
    let y=(f32(i)-3.0)*0.25333334
    mount stock.Neon(face+vec3(-0.25,y,0.015),vec3(0.022,0.004,0.004),col*0.89)
  }
  for j in 0..3{
    let color=if j<=index {col*1.65} else {#263646}
    mount stock.Neon(face+vec3(0.053*f32(j-1),0.91,0.02),vec3(0.017,0.028,0.006),color)
  }
  mount stock.Neon(face+vec3(0.24,1.52*(v/6.0-0.5),0.018),vec3(0.033,0.011,0.006),col*2.4)
  mount stock.Post(pos+vec3(0.0,1.035,0.0),0.035,0.104,#a0acb1)
  mount stock.Post(pos+vec3(0.0,1.08,0.0),0.015,0.068,col)
  mount stock.Neon(face+vec3(0.0,-0.92,0.016),vec3(0.22,0.007,0.004),col*0.42)
}
// One pulse per 0.25 C crossing this junction. Pulse position uses the
// charge that has actually crossed, and brightness uses the measured current.
part pulse(at:vec3,passed:f32,amps:f32,col:vec3){
  let power=saturate(amps*1.35)
  for i in 0..7{
    let x=f32(i-3)
    let light=1.0-smoothstep(0.0,1.5,abs(x+4.0-8.0*fract(4.0*passed)))
    let p=at+vec3(x*0.027,-0.89,0.34)
    mount stock.Neon(p,vec3(0.009,0.024,0.005),col*(0.04+power*(0.38+light*2.8)))
  }
}
part instrument(v:vec3,amps:vec2,dx:f32,dz:f32,touching:bool,conducting:bool){
  mount module(first(),v.x,#ffa842,0)
  mount module(middle(),v.y,#b299ff,1)
  mount module(last(dx,dz),v.z,#52ffc0,2)
  mount pulse(vec3(-0.3125,0.0,0.0),6.0-v.x,amps.x,#ffc377)
  if touching{
    let col=if conducting {#67ffcf} else {#ff6255}
    mount pulse(vec3(0.3125,0.0,dz),v.z,amps.y,col)
    mount stock.Neon(vec3(0.3125,0.0,dz+0.285),vec3(0.007,0.79,0.007),col*0.9)
  }
  mount stock.Plate(vec3(0.123,-1.05,0.25),vec3(1.136,0.05,0.61),#263343)
  for i in 0..41{
    let p=vec3(0.124+0.054*f32(i-20),-1.049,0.868)
    let tall=if i%5==0 {0.032} else {0.013}
    mount stock.Neon(p,vec3(0.003,tall,0.003),#90bad6*0.6)
  }
}
on view(_alpha){
  camera{eye:vec3(0.0,0.0,20.0),look:vec3(0.0),fov:28.072487deg,near:0.08,range:80.0}
  sun{dir:normalize(vec3(-0.43,0.84,0.61)),color:vec3(1.7),ambient:0.57}
  grade{bloom:0.10,exposure:1.05,vignette:0.19}
  let v=vec3(leftV,midV,rightV)
  mount instrument(v,vec2(inputA,current),gap,slide,area>0.0,gain>0.0) at transform(anchor(),rotation(),vec3(scaleRig()))
}
