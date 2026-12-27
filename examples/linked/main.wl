// 06.04 Select a datum to drive a single simulation, with no page script.
use kit from "std/stock"
use studio from "../shared/studio.wl"
program "电力调度 · 三小时负荷" {tick_rate:60hz}
input demand:i32=36
input aspectRatio:f32=1.78
output dots:i32=36
output tint:vec3=vec3(1.0)
output height:f32=1.0
state time:f32=0.0
state load:f32=36.0
presentation {
  theme:"dark",brand:"电力调度",subtitle:"演示数据　/　小时平均负荷",accent:#68ded5,
  controls:{demand:{unit:"MW",min:0,max:100},aspectRatio:{bind:"aspect"}},
  chapters:[
    {id:"plant",title:"高峰何时出现？",layout:"feature",duration:45,
     body:"点击柱形。塔高和光点数随负荷变化，颜色从青色渐变为橙色。",
     nodes:[
      {id:"series",kind:"chart",type:"column",unit:"MW",select:{field:"value",control:"demand"},
       rows:[{key:"a",label:"17 时",value:36},{key:"b",label:"18 时",value:88},{key:"c",label:"19 时",value:59}]},
      {id:"reading",kind:"text",text:"当前负荷　{values.demand} MW",tone:"accent"}
     ]}
  ]
}
sky(d,lighting){if lighting{return studio.backdrop(d,true)};return mix(#071329,#164461,1.0-smoothstep(-0.38,0.1,d.y))}
on tick(dt){
  time+=dt
  load=mix(load,f32(demand),1.0-exp(-8.5*dt))
  dots=i32(load+0.5)
  tint=mix(#31fff2,#ff9341,smoothstep(38.0,86.0,load))
  height=load*0.022+0.04
}
on view(_a){
  let ctr=if aspectRatio>1.1{vec3(-1.65,1.95,0.0)}else{vec3(0.0,6.8,0.0)}
  let dist=if aspectRatio>1.1{9.2}else{22.0}
  camera{eye:ctr+vec3(0.0,3.0,dist),look:ctr,near:0.04,range:45.0,fov:38deg}
  sun{dir:normalize(vec3(0.55,1.0,0.22)),color:vec3(1.8),ambient:0.69}
  grade{bloom:0.16,exposure:1.0}
  mount kit.Post(vec3(0.0,-0.06,0.0),0.08,1.78,#394c61)
  mount kit.Post(vec3(0.0,height,0.0),height,0.82,tint)
  for i in 0..100{
    if i<dots{
      let a=f32(i)*2.4+time
      let y=fract(f32(i)*0.17+time*0.26)
      let p=vec3(sin(a)*1.34,y*(2.0*height+0.55),cos(a)*1.34)
      mount kit.Neon(p,vec3(0.026,0.06,0.026),1.9*tint)
    }
  }
}
