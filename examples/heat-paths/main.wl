// A steady-state network. All distances are metres, area in m², power in W.
// The geometry below illustrates heat paths. It is not a dimensional drawing.
use physics from "std/transport"
use kit from "std/stock"
use noise from "std/noise"
program "芯片的热量去了哪里" {tick_rate:60hz}

network sink(watts:f32,h:f32,ambient:f32){
  fixed room=ambient
  node chip,plate,fins
  inject chip=watts
  link contact(chip,plate)=physics.layer(6.0,0.0016,0.0008)
  link bridge(chip,fins)=physics.layer(360.0,0.00008,0.018)
  resistance base(plate,fins)=0.075
  link chassis(plate,room)=physics.film(18.0,0.06)
  link fan(fins,room)=physics.film(h,0.12)
  solve chip,plate,fins,fan,chassis
}

input power:i32=180
input cooling:i32=42
input aspect:f32=1.7777778
input seconds:f32=0.0
output junction:i32=0
output spreader:i32=0
output blades:i32=0
output airWatts:i32=0
output caseWatts:i32=0
output error:f32=0.0
output status:i32=0
output revisions:i32=0
imprint digits[3584] from "caption.core" to "levels.chip" fit morph 380ms

presentation {
  version:1,theme:"dark",brand:"热设计实验室    /    THERMAL LAB",subtitle:"01     传热路径",
  accent:#ffb161,foreground:#fff8ee,background:#071826,autoplay:true,loop:true,
  controls:{
    aspect:{bind:"aspect"},seconds:{bind:"elapsed"},
    power:{min:60,max:240,label:"芯片功耗",unit:" W"},
    cooling:{min:24,max:96,label:"换热系数",unit:" W/(m²·K)"}
  },
  chapters:[{id:"heat",title:"热量去了哪里",kicker:"稳态传热    /    室温 24 °C",layout:"feature",duration:24,
    nodes:[
      {id:"caption",kind:"text",lang:"zh-CN",flow:{keepUnits:true,balance:true,leading:1.6},
        rich:[{text:"芯片温度 "},{id:"core",text:"{outputs.junction}",reserveDigits:3,weight:750,color:#ffb161},
          {text:" °C。散热片带走 "},{text:"{outputs.airWatts}",color:#72e0ed,weight:700},
          {text:" W，其余 "},{text:"{outputs.caseWatts}",weight:700},{text:" W 经机壳散出。"}]},
      {id:"source",kind:"control",control:"power"},
      {id:"flow",kind:"control",control:"cooling"},
      {id:"levels",kind:"chart",type:"column",unit:"°C",duration:0,
        rows:[{key:"chip",label:"芯片",value:"{outputs.junction}",color:#ffb161},
          {key:"plate",label:"均热板",value:"{outputs.spreader}",color:#ffd398},
          {key:"fin",label:"散热片",value:"{outputs.blades}",color:#72e0ed}]}
    ]}
  ]
}

@on_change fn inspect(){
  let r=sink(f32(power),f32(cooling),24.0)
  status=r.status
  error=r.residual
  revisions+=1
  if status==0{
    junction=i32(round(r.chip))
    spreader=i32(round(r.plate))
    blades=i32(round(r.fins))
    airWatts=i32(round(r.fan))
    // Allocate the remaining whole watts after rounding the first branch.
    caseWatts=power-airWatts
  }
}
on start {inspect()}
on tick(dt){inspect()}

sky(d,lighting){
  if lighting{return #386175}
  return mix(#030a14,#133647,1.0-smoothstep(0.0,0.47,distance(d.xy,vec2(0.16,-0.09))))
}

part Cooler(t:f32,heat:f32,air:f32){
  let warm=mix(#ffdc8c,#ff5b20,heat)
  let ice=mix(#318ba9,#88eafe,air)
  mount kit.Plate(vec3(0.0,-0.29,0.0),vec3(1.08,0.052,0.84),#173944)
  mount kit.Plate(vec3(0.0,-0.205,0.0),vec3(1.03,0.027,0.79),#4b8091)
  mount kit.Neon(vec3(0.0,-0.16,0.0),vec3(1.0,0.008,0.78),ice*0.85)
  for i in 0..25{
    let x=0.077*f32(i-12)
    mount kit.Plate(vec3(x,0.0,0.0),vec3(0.017,0.15,0.72),#65adbd)
    mount kit.Neon(vec3(x,0.154,0.0),vec3(0.012,0.005,0.704),ice*0.73)
    mount kit.Neon(vec3(x,0.0,0.72),vec3(0.012,0.14,0.005),ice*0.38)
  }
  mount kit.Plate(vec3(0.0,0.19,0.0),vec3(0.78,0.036,0.58),#b87745)
  mount kit.Neon(vec3(0.0,0.238,0.0),vec3(0.765,0.006,0.565),warm*0.84)
  mount kit.Plate(vec3(0.0,0.267,0.0),vec3(0.73,0.022,0.54),#233744)
  for k in 0..4{
    let signX=if k%2==0 {1.0} else {-1.0}
    let signZ=if k<2 {1.0} else {-1.0}
    mount kit.Post(vec3(signX*0.66,0.29,signZ*0.47),0.016,0.034,#d5d2be)
  }
  for i in 0..6{
    for j in 0..4{
      let v=vec3(0.17*f32(i)-0.425,0.309,0.17*f32(j)-0.255)
      let glow=0.93+0.34*sin(1.570796*t+f32(i+j))
      mount kit.Neon(v,vec3(0.079,0.013,0.079),warm*(0.58+heat)*glow)
    }
  }
  for i in 0..220{
    let signX=if i%2==0 {1.0} else {-1.0}
    let x=noise.hash2(i,0)
    let z=noise.hash2(i,1)
    let f=fract(0.5*t+x)
    let p=vec3(signX*(0.81+0.34*f),0.04+0.73*f*f,1.32*(z-0.5))
    let r=0.009*sin(f*3.14159265)
    mount kit.Neon(p,vec3(r,r*(1.0+air),r),ice*(air+0.48))
  }
}
fn position(uv:vec2,z:f32)->vec3{
  return vec3((uv-vec2(0.5))*vec2(aspect,-1.0)*(10.0-0.5*z),z)
}
on view(_alpha){
  camera{eye:vec3(0.0,0.0,20.0),look:vec3(0.0),fov:28.072487deg,near:0.08,range:80.0}
  sun{dir:normalize(vec3(0.27,0.9,0.7)),color:vec3(1.5),ambient:0.62}
  grade{bloom:0.085,exposure:1.05,vignette:0.16}
  if digits_status==1 && digits_fit.w>0.0 && status==0{
    let mid=digits_fit.xy+digits_fit.zw*0.5
    let span=min(digits_fit.z*aspect,digits_fit.w)
    let hot=saturate((f32(junction)-30.0)/65.0)
    let air=f32(airWatts)/f32(power)
    let origin=position(mid+vec2(0.0,0.178*span),0.0)
    let pose=axis_angle(vec3(1.0,0.0,0.0),0.49)*yaw(0.45+0.17*sin(seconds*0.2617994))
    mount Cooler(seconds,hot,air) at transform(origin,pose,vec3(span*2.80))
    let width=0.64*span
    let height=width*digits_box.w/(digits_box.z*aspect)
    let color=if digits_selected {#fff7d7} else {mix(#ffd88c,#ff7127,hot)}
    for i in 0..len(digits){
      let sample=digits[i]
      let h=noise.hash2(i,2)
      let offset=(sample.xy-vec2(0.50,0.50))*vec2(width/aspect,height)
      let p=position(mid+vec2(0.0,-0.231*span)+offset,span*(h-0.5)*0.72)
      let size=width*0.041*(0.47+0.64*sample.z)
      mount kit.Neon(p,vec3(size,size,1.9*size),color*(0.50+1.55*h))
    }
  }
}
