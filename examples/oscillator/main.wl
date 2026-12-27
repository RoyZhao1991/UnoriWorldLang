// The orange trial and the teal control start at rest at the same displacement.
use osc from "std/oscillator"
program "阻尼实验室  /  回到平衡点" {tick_rate:60hz,aspect:1.7777778}
input chapter:i32=0
input seconds:f32=0.0
input playingPaused:bool=true
input mass:f32=1.0
input stiffness:f32=16.0
input displacement:f32=0.10
input zeta:f32=0.18
input switchAt:f32=0.0
input testOver:bool=true
presentation {
  theme:"light",brand:"UNORI    /    力学实验室",background:"#f7f6ef",accent:"#006e67",foreground:"#142e37",
  autoplay:false,
  controls:{
    chapter:{bind:"index"},seconds:{bind:"elapsed"},playingPaused:{bind:"paused"},
    mass:{label:"小车质量",min:0.5,max:4.0,unit:"kg"},
    stiffness:{label:"弹簧劲度系数",min:4.0,max:36.0,unit:"N/m"},
    displacement:{label:"初始位移",min:0.05,max:0.12,unit:"m"},
    zeta:{label:"实验组阻尼比",min:0,max:2},
    switchAt:{label:"从何时改变阻尼",min:0,max:4,unit:"s"},
    testOver:{label:"优先观察过阻尼"}
  },
  objects:[
    {id:"pair",kind:"group",controls:["mass","stiffness","displacement"]},
    {id:"reference",kind:"cart",parent:"pair"},
    {id:"experiment",kind:"cart",parent:"pair",controls:["zeta","switchAt"]},
    {id:"curves",kind:"plot",controls:["zeta","switchAt"]}
  ],
  chapters:[
    {id:"release",title:"同时释放",layout:"stage",duration:8,focus:"pair",cues:[{at:4,id:"halfway"}]},
    {id:"choose",title:"继续加大阻尼？",label:"做个预测",layout:"feature",duration:0.5,wait:true,
      kicker:"第二步    /    选择实验",
      body:"两辆车的质量、弹簧和初始位移始终相同。绿色小车保持临界阻尼。选一个条件，让橙色小车再跑一次。",
      nodes:[
        {id:"more",kind:"action",tone:"primary",label:"试试过阻尼    ζ = 1.80",
          actions:[{action:"set",changes:{testOver:true}},{action:"jump",key:"trial"},{action:"resume"}]},
        {id:"less",kind:"action",label:"试试欠阻尼    ζ = 0.20",
          actions:[{action:"set",changes:{testOver:false}},{action:"jump",key:"trial"},{action:"resume"}]},
        {id:"note",kind:"text",size:0.88,text:"横轴为位移，纵轴为速度除以固有角频率。原点表示静止平衡。"}
      ]},
    {id:"trial",title:"对齐初始位置",layout:"stage",focus:"pair",duration:0.8,
      when:{control:"testOver",equals:true,then:"over"},next:"under"},
    {id:"under",title:"欠阻尼",layout:"stage",focus:"experiment",duration:8,set:{zeta:0.2,switchAt:0},next:"result"},
    {id:"over",title:"过阻尼",layout:"stage",focus:"experiment",duration:8,set:{zeta:1.8,switchAt:0},next:"result"},
    {id:"result",title:"临界与回稳",layout:"stage",focus:"curves",duration:8,wait:true}
  ]
}

const PAPER:vec4=vec4(0.965,0.962,0.938,1.0)
const INK:vec4=vec4(0.075,0.174,0.191,1.0)
const SOFT:vec4=vec4(0.286,0.368,0.390,1.0)
const HAIR:vec4=vec4(0.069,0.204,0.212,0.18)
const TEAL:vec4=vec4(0.0,0.441,0.407,1.0)
const ORANGE:vec4=vec4(0.827,0.290,0.078,1.0)
const WHITE:vec4=vec4(1.0,1.0,1.0,1.0)
const N:i32=144
const START:f32=0.18

state held:i32=0
state preview:f32= -1.0
state manual:f32= -1.0
state oldChapter:i32= -1
state oldRatio:f32= -1.0
state oldClock:f32= -1.0
state lastW:f32= -1.0
state lastZ:f32= -1.0
state lastSwitch:f32= -1.0
state lastStart:f32= -1.0
state plot:[vec2;145]=[vec2(0.0);145]
state path:[vec2;145]=[vec2(0.0);145]
state marker:[vec2;145]=[vec2(0.0);145]
output sampleTime:f32=0.0
output ratio:f32=0.18
output omega:f32=4.0
output coefficient:f32=1.44
output reference:vec2=vec2(0.1,0.0)
output experiment:vec2=vec2(0.1,0.0)
output joules:vec2=vec2(0.08)
output sampleCount:i32=0

fn resetLocal(){manual= -1.0;preview= -1.0;held=0}
fn adjust(p:vec2){
  if held==1 {
    let u=round(clamp((p.x-69.0)/438.0,0.0,1.0)*100.0)/50.0
    manual=if abs(u-1.0)<0.045 {1.0} else {u}
  }
  if held==2 {preview=4.0*saturate((p.x-626.0)/577.0)}
}
fn logical(p:vec2)->vec2{return vec2(640.0+360.0*p.x,360.0-360.0*p.y)}
on pointer down(p,b){
  if b!=0 || chapter==1 {return}
  let hit=logical(p)
  if hit.x>44.0 && hit.x<534.0 && abs(hit.y-557.0)<24.0 {held=1}
  if hit.x>606.0 && hit.x<1224.0 && hit.y>190.0 && hit.y<470.0 {held=2}
  if hit.x>1101.0 && hit.x<1230.0 && abs(hit.y-562.0)<21.0 {resetLocal()}
  adjust(hit)
}
on pointer move(p,_d){if held!=0 {adjust(logical(p))}}
on pointer up(_p,_b){held=0}
on key "KeyR" down {resetLocal()}
on key "Digit1" down {manual=0.2}
on key "Digit2" down {manual=1.0}
on key "Digit3" down {manual=1.8}

fn sample(t:f32)->vec2 {
  let s=vec2(displacement,0.0)
  if chapter==2 {return osc.evolve(s,omega,ratio,t)}
  return osc.switched(s,omega,START,ratio,switchAt,t)
}
on tick(_dt){
  if oldChapter!=chapter || oldRatio!=zeta || lastSwitch!=switchAt && chapter!=2 {resetLocal()}
  if seconds!=oldClock && !playingPaused && held!=2 {preview= -1.0}
  oldClock=seconds
  oldChapter=chapter
  oldRatio=zeta
  sampleTime=if preview>=0.0 {preview} else {if chapter==2 {0.0} else {clamp(seconds*0.5,0.0,4.0)}}
  omega=osc.natural(mass,stiffness)
  ratio=if manual>=0.0 {manual} else {if chapter==2 {if testOver {1.8} else {0.2}} else {zeta}}
  let applied=if chapter!=2 && sampleTime<switchAt {START} else {ratio}
  coefficient=osc.viscous(mass,stiffness,applied)
  reference=osc.evolve(vec2(displacement,0.0),omega,1.0,sampleTime)
  experiment=sample(sampleTime)
  joules=vec2(osc.energy(reference,mass,stiffness),osc.energy(experiment,mass,stiffness))
  let atTime=if chapter==2 {0.0} else {switchAt}
  if lastW!=omega || lastZ!=ratio || lastSwitch!=atTime || lastStart!=displacement {
    for i in 0..N+1 {
      let t=4.0*f32(i)/f32(N)
      let base=osc.evolve(vec2(displacement,0.0),omega,1.0,t)
      let variant=sample(t)
      plot[i]=vec2(base.x,variant.x)
      path[i]=vec2(variant.x,variant.y/omega)
      marker[i]=vec2(base.x,base.y/omega)
    }
    lastW=omega;lastZ=ratio;lastSwitch=atTime;lastStart=displacement
    sampleCount+=1
  }
}

fn cart(y:f32,s:vec2,ref:bool){
  let color=if ref {TEAL} else {ORANGE}
  let x=310.0+s.x*1240.0
  let cm=s.x*100.0
  if ref {text(vec2(68.0,y-73.0),17.0,color,LEFT,"A    临界阻尼     ζ = 1.00")}
  else {text(vec2(68.0,y-73.0),17.0,color,LEFT,"B    实验组        ζ = {ratio:.2}")}
  text(vec2(508.0,y-76.0),20.0,INK,RIGHT,"{cm:.2} cm")
  line(vec2(310.0,y-45.0),vec2(310.0,y+35.0),1.4,vec4(INK.xyz,0.32))
  rect(vec2(67.0,y-26.0),vec2(9.0,54.0),INK,1.0)
  for i in 0..6 {
    let h=y-24.0+f32(i)*9.0
    line(vec2(57.0,h+7.0),vec2(67.0,h),1.6,SOFT)
  }
  let anchor=vec2(77.0,y-3.0)
  let end=x-34.0
  let span=(end-86.0)/18.0
  var prev=anchor
  for j in 0..19 {
    let point=vec2(86.0+f32(j)*span,y-3.0+(if j==0 || j==18 {0.0} else {if j%2==0 {10.0} else {-10.0}}))
    line(prev,point,2.1,SOFT)
    prev=point
  }
  line(prev,vec2(x-24.0,y-3.0),2.0,SOFT)
  let left=x-28.0
  rect(vec2(left,y-22.0),vec2(56.0,35.0),color,5.0)
  line(vec2(left+7.0,y-17.0),vec2(x+20.0,y-17.0),2.0,vec4(WHITE.xyz,0.44))
  for j in 0..2 {
    let q=vec2(x+f32(j*2-1)*17.0,y+15.0)
    circle(q,8.0,INK);circle(q,3.0,PAPER)
  }
  line(vec2(67.0,y+24.0),vec2(508.0,y+24.0),2.0,INK)
  for i in 0..11 {
    let d=310.0+f32(i-5)*37.2
    line(vec2(d,y+25.0),vec2(d,y+31.0),1.0,SOFT)
  }
}
fn coord(t:f32,x:f32)->vec2{return vec2(626.0+144.25*t,337.0-107.0*x/displacement)}
fn graph(){
  text(vec2(626.0,165.0),18.0,INK,LEFT,"位移  /  cm")
  text(vec2(1203.0,165.0),16.0,SOFT,RIGHT,"拖动游标读数     t = {sampleTime:.2} s")
  for i in 0..5 {
    let q=coord(f32(i),0.0)
    line(vec2(q.x,209.0),vec2(q.x,465.0),1.0,HAIR)
    text(vec2(q.x,473.0),14.0,SOFT,CENTER,"{i} s")
  }
  for i in 0..5 {
    let cm=f32(2-i)*displacement*50.0
    let y=coord(0.0,cm*0.01).y
    line(vec2(626.0,y),vec2(1203.0,y),if i==2 {1.7} else {1.0},if i==2 {SOFT} else {HAIR})
    text(vec2(608.0,y-9.0),14.0,SOFT,RIGHT,"{cm:.1}")
  }
  for i in 1..N+1 {
    let t=4.0*f32(i)/f32(N)
    let p=4.0*f32(i-1)/f32(N)
    line(coord(p,plot[i-1].x),coord(t,plot[i].x),3.25,TEAL)
    if abs(ratio-1.0)>0.0001 || i%4<2 {
      line(coord(p,plot[i-1].y),coord(t,plot[i].y),2.8,ORANGE)
    }
  }
  let a=coord(sampleTime,reference.x)
  let b=coord(sampleTime,experiment.x)
  line(vec2(a.x,207.0),vec2(a.x,464.0),1.4,INK)
  circle(a,7.0,PAPER);circle(a,5.0,TEAL)
  circle(b,6.0,PAPER);circle(b,4.5,ORANGE)
}
fn phasePoint(p:vec2)->vec2{return vec2(951.0,347.0)+vec2(p.x,-p.y)*(184.0/displacement)}
fn phase(){
  text(vec2(952.0,103.0),17.0,SOFT,CENTER,"相平面    /    位移与速度")
  line(vec2(730.0,347.0),vec2(1176.0,347.0),1.3,HAIR)
  line(vec2(951.0,150.0),vec2(951.0,542.0),1.3,HAIR)
  for i in 1..N+1 {
    line(phasePoint(path[i-1]),phasePoint(path[i]),3.0,ORANGE)
    line(phasePoint(marker[i-1]),phasePoint(marker[i]),3.0,TEAL)
  }
  circle(phasePoint(path[0]),6.0,INK)
  text(vec2(1135.0,313.0),15.0,SOFT,CENTER,"起点")
  text(vec2(1198.0,338.0),17.0,SOFT,CENTER,"x")
  text(vec2(952.0,128.0),16.0,SOFT,CENTER,"v / ω₀")
  text(vec2(951.0,576.0),17.0,SOFT,CENTER,"绿色为临界参照，橙色为当前实验轨迹")
}
fn header(){
  text(vec2(66.0,30.0),14.0,TEAL,LEFT,"U N O R I      /      力 学 实 验 室")
  if chapter==0 || chapter==2 {text(vec2(63.0,59.0),39.0,INK,LEFT,"阻尼越大，回稳越快吗？")}
  if chapter==3 || chapter==4 {
    if ratio<1.0 {text(vec2(63.0,59.0),37.0,INK,LEFT,"小车能越过平衡点吗？")}
    else {text(vec2(63.0,59.0),37.0,INK,LEFT,"哪辆车先靠近平衡点？")}
  }
  if chapter==5 {text(vec2(63.0,59.0),37.0,INK,LEFT,"临界阻尼怎样兼顾速度与稳定？")}
  text(vec2(1204.0,40.0),19.0,INK,RIGHT,"m = {mass:.2} kg        k = {stiffness:.1} N/m")
  text(vec2(1204.0,78.0),16.0,SOFT,RIGHT,"初速度为零     初位移 {displacement*100.0:.1} cm     半速播放")
  if chapter==5 {text(vec2(1204.0,103.0),14.0,SOFT,RIGHT,"m x″ + c x′ + k x = 0     线性弹簧，无外力驱动")}
  line(vec2(67.0,129.0),vec2(1204.0,129.0),1.0,HAIR)
}
fn explanation(){
  text(vec2(67.0,502.0),17.0,INK,LEFT,"拖动改变阻尼比")
  text(vec2(507.0,502.0),17.0,ORANGE,RIGHT,"ζ = {ratio:.2}")
  line(vec2(69.0,557.0),vec2(507.0,557.0),4.0,HAIR)
  line(vec2(69.0,557.0),vec2(69.0+219.0*ratio,557.0),4.0,ORANGE)
  line(vec2(288.0,545.0),vec2(288.0,569.0),1.5,INK)
  circle(vec2(69.0+219.0*ratio,557.0),11.0,ORANGE)
  circle(vec2(69.0+219.0*ratio,557.0),4.0,WHITE)
  text(vec2(69.0,579.0),14.0,SOFT,LEFT,"0    无阻尼")
  text(vec2(288.0,579.0),14.0,SOFT,CENTER,"1    临界")
  text(vec2(507.0,579.0),14.0,SOFT,RIGHT,"2    过阻尼")
  let onset=if chapter==2 {0.0} else {switchAt}
  if onset>0.0 {
    text(vec2(626.0,525.0),17.0,INK,LEFT,"前 {onset:.2} 秒用 ζ = 0.18，随后切换至设定值。")
  } else {
    if ratio==0.0 {text(vec2(626.0,525.0),17.0,INK,LEFT,"无阻尼时，机械能守恒，小车持续振动。")}
    if ratio>0.0 && ratio<1.0 {text(vec2(626.0,525.0),17.0,INK,LEFT,"阻尼比小于 1，小车会越过平衡点。")}
    if ratio==1.0 {text(vec2(626.0,525.0),17.0,INK,LEFT,"临界阻尼使小车在不越过原点的条件下最快回稳。")}
    if ratio>1.0 {text(vec2(626.0,525.0),17.0,INK,LEFT,"阻尼比大于 1，继续加大阻尼会拖慢回稳。")}
  }
  text(vec2(626.0,565.0),15.0,SOFT,LEFT,"B 组机械能 {joules.y*1000.0:.2} mJ     阻尼系数 {coefficient:.2} N·s/m")
  rect(vec2(1109.0,547.0),vec2(96.0,37.0),vec4(TEAL.xyz,0.11),7.0)
  text(vec2(1157.0,556.0),15.0,TEAL,CENTER,"复位  R")
  line(vec2(67.0,625.0),vec2(1204.0,625.0),1.0,HAIR)
}
on view(_alpha){
  rect(vec2(0.0),vec2(1280.0,720.0),PAPER,0.0)
  if chapter==1 {phase();return}
  header()
  cart(238.0,reference,true)
  cart(399.0,experiment,false)
  graph()
  explanation()
}
