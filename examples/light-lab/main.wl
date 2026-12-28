// A collimated beam crosses the two faces of an uncoated glass plate.
// Positions in the optical model are millimetres. The drawing is a section.
use kit from "std/stock"
use labels from "std/labels"
program "光的去向  /  玻璃实验室" {tick_rate:60hz}
optics pane slab {
  front:0.0,back:20.0,receiver:40.0,ior:1.5,
  center:vec2(0.0),half:vec2(32.0,14.0)
}

input chapter:i32=0
input aspect:f32=1.7777778
input angle:i32=42
output passed:i32=0
output reflected:i32=0
output landing:i32=0
output status:i32=0
output transmit:f32=0.0
output hit:vec2=vec2(0.0)
output leave:vec2=vec2(0.0)
state clock_:f32=0.0
state incoming:vec3=vec3(0.0,0.0,1.0)
output revisions:i32=0

presentation {
  version:1,theme:"dark",brand:"光学实验室     /     OPTICS",subtitle:"01     平行玻璃板",
  accent:#70e2d6,foreground:#f3f8f8,background:#061424,autoplay:true,
  controls:{
    chapter:{bind:"index"},aspect:{bind:"aspect"},
    angle:{min:0,max:60,label:"入射角",unit:"°"}
  },
  objects:[
    {id:"sample",kind:"slab",controls:["angle"]},
    {id:"transmitted",kind:"beam",parent:"sample"},
    {id:"measure",kind:"reading",parent:"transmitted"}
  ],
  chapters:[
    {id:"beam",title:"光穿过玻璃",kicker:"01    /    折射",duration:13,layout:"feature",focus:"sample",
      nodes:[
        {id:"intro",kind:"text",lang:"zh-CN",size:1.08,flow:{keepUnits:true,leading:1.75,balance:true},
          rich:[{text:"光以 "},{text:"{values.angle}",reserveDigits:2,weight:700,color:#ffcc82},{text:"° 射入厚 "},
            {text:"20",weight:700},{text:" mm 的玻璃板。改变角度，出射光仍与入射光平行。"}]},
        {id:"tilt",kind:"control",control:"angle"},
        {id:"move",kind:"action",tone:"primary",label:"测量落点",actions:[{action:"jump",key:"distance"}]}
      ]},
    {id:"distance",title:"落点在哪里？",kicker:"02    /    横向距离",duration:14,layout:"feature",focus:"transmitted",
      nodes:[
        {id:"ruler",kind:"metric",label:"接收屏上的横坐标",path:"outputs.landing",unit:"mm",tone:"accent"},
        {id:"reading",kind:"text",flow:{keepUnits:true,leading:1.64},
          rich:[{text:"原点在入射点正下方。接收屏离出射面 "},{text:"20",weight:700},{text:" mm，图中数值四舍五入到毫米。"}]},
        {id:"change",kind:"control",control:"angle"},
        {id:"next",kind:"action",label:"查看能量分配",actions:[{action:"jump",key:"power"},{action:"resume"}]}
      ]},
    {id:"power",title:"多少光能到达？",kicker:"03    /    首次透射",duration:10,layout:"split",focus:"measure",
      body:"空气中的无镀膜平板，折射率为 1.50。只统计第一次穿过两面的光，忽略吸收和内部多次反射。",
      nodes:[
        {id:"transfer",kind:"text",size:1.14,flow:{keepUnits:true,units:["份"],balance:true},rich:[
          {text:"每 1,000 份光能中，有 "},
          {id:"powerReading",text:"{outputs.passed}",weight:700,color:#70e2d6,
            motion:{target:"powerChart",key:"through",delay:0.8,duration:1.1,from:{opacity:1},peak:1.4}},
          {text:" 份直接透过。"}]},
        {id:"powerChart",kind:"chart",type:"column",unit:"份",duration:0,
          rows:[{key:"through",label:"首次透射",value:"{outputs.passed}",color:#70e2d6},
                {key:"other",label:"界面反射",value:"{outputs.reflected}",color:#ffbc66}]},
        {id:"adjust",kind:"control",control:"angle"}
      ]}
  ]
}

@on_change fn measureBeam(){
  revisions+=1
  let a=f32(angle)*1deg
  incoming=vec3(sin(a),0.0,cos(a))
  hit=pane(vec2(0.0),incoming)
  status=pane_status(hit,incoming)
  leave=pane_exit(hit,incoming)
  transmit=pane_transmission(hit,incoming)
  passed=i32(round(1000.0*transmit))
  reflected=1000-passed
  landing=i32(round(hit.x))
}
on start {measureBeam()}
on tick(dt){clock_+=dt;measureBeam()}

material Crystal blend two_sided {
  surface(f){
    let rim=pow(1.0-abs(dot(f.normal,f.view)),2.0)
    let tint=mix(#0a5677,#4abbd3,rim)
    return Surface{normal:f.normal,albedo:tint,rough:0.22,metal:0.34,
      glow:tint*0.19,opacity:0.20+0.36*rim}
  }
}
sky(d,lighting){
  if lighting{return #2d515e}
  return mix(#051020,#11324c,0.35+0.34*d.x+0.3*d.y)
}
part beam(a:vec3,b:vec3,r:f32,tint:vec3){
  place kit.Pipe with kit.Lamp at transform((a+b)*0.5,rotation_between(vec3(0.0,1.0,0.0),normalize(b-a)),vec3(r,distance(a,b)*0.5,r)) tint vec4(tint,1.0)
}
part rail(y:f32,z:f32){
  mount beam(vec3(-3.2,y,z),vec3(3.2,y,z),0.008,#4b98b2)
}
part edge(x:f32,y:f32){
  mount beam(vec3(x,y,-1.4),vec3(x,y,1.4),0.008,#6ccfe2)
}

on view(_alpha){
  let slim=aspect<=1.05
  let r=if slim {max(30.0,16.0/aspect)} else {max(14.2,30.0/aspect)}
  let center=if slim {vec3(0.8,r*0.128,0.0)} else {vec3(-0.116*r*aspect,0.0,0.0)}
  camera{eye:center+vec3(0.115*r,0.20*r,r),look:center,fov:36deg,near:0.03,range:90.0}
  sun{dir:normalize(vec3(0.34,0.65,0.74)),color:vec3(1.3),ambient:0.49}
  grade{bloom:0.095,exposure:1.0,vignette:0.13}
  if chapter<2 && status==0 {
    draw kit.Block with Crystal at transform(vec3(0.0),NO_ROTATION,vec3(3.2,1.0,1.4))
    for j in 0..2{
      let sign_=f32(j)*2.0-1.0
      mount rail(sign_,1.4)
      mount rail(sign_,-1.4)
      mount edge(3.2,sign_)
      mount edge(-3.2,sign_)
      mount beam(vec3(sign_*3.2,1.0,1.4),vec3(sign_*3.2,-1.0,1.4),0.008,#69aabe)
    }
    let top=vec3(0.0,1.0,0.0)
    let bottom=vec3(leave.x*0.1,-1.0,0.0)
    let end=vec3(hit.x*0.1,-3.0,0.0)
    let source=top+vec3(-incoming.x,incoming.z,0.0)*2.40
    let amber=#ffbb51*2.3
    let mint=#42fddd*2.2*transmit
    mount beam(source,top,0.014,amber)
    mount beam(top,bottom,0.016,#bcfffd*2.1)
    mount beam(bottom,end,0.014,mint)
    mount beam(vec3(-1.0,-3.0,0.0),vec3(5.2,-3.0,0.0),0.008,#4d96a6)
    for j in 0..31{
      let x=f32(j)*0.2-1.0
      let height=if j%5==0 {0.12} else {0.05}
      mount beam(vec3(x,-3.0,0.0),vec3(x,-3.0-height,0.0),0.008,#5196ac)
    }
    for j in 0..31{
      let u=fract(clock_*0.19+f32(j)/31.0)*3.0
      var p=mix(source,top,min(1.0,u))
      var c=amber
      if u>=1.0 {p=mix(top,bottom,min(1.0,u-1.0));c=#aaffff*2.0}
      if u>=2.0 {p=mix(bottom,end,u-2.0);c=mint}
      mount kit.Neon(p,vec3(0.021),c*2.3)
    }
    for j in 0..13{
      let y=2.0+f32(j)*0.12
      mount beam(vec3(0.0,y-1.0,0.0),vec3(0.0,y-0.94,0.0),0.006,#4e7992)
    }
    mount kit.Neon(end,vec3(0.045),mint*2.0)
    if !slim {
      let t=hud_project(top).xy
      let b=hud_project(bottom).xy
      let h=hud_project(end).xy
      let fitted=labels.row(vec4(t.y-42.0,b.y+56.0,h.y+25.0,0.0),vec4(22.0,22.0,22.0,0.0),3,90.0,618.0,9.0)
      if fitted.status==labels.SOLVED{
        let y=fitted.centers
        let ink=vec4(0.72,0.89,0.95,1.0)
        let warm=vec4(1.0,0.78,0.45,1.0)
        let cold=vec4(0.43,0.99,0.87,1.0)
        let x=hud_size().x*0.51
        line(t,vec2(t.x+38.0,y.x),1.1,warm)
        text(vec2(t.x+46.0,y.x-9.0),16.0,warm,LEFT,"入射  {angle}°")
        line(b,vec2(x+64.0,y.y),0.9,ink)
        text(vec2(x,y.y-9.0),16.0,ink,LEFT,"出射面")
        line(h,vec2(x+64.0,y.z),0.9,cold)
        text(vec2(x,y.z-9.0),16.0,cold,LEFT,"{landing} mm")
      }
    }
  }
}
