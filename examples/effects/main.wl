use fx from "std/effects"
use m from "std/morph"
use n from "std/noise"
program "光迹与气流  /  粒子研究" {aspect:1.7777778,frame_ms:16.6}
input chapter:i32=0
input progress:f32=0.0
input budget:i32=360
input wind:f32=0.67
input speed:f32=1.0
output particles:i32=360
presentation {
  theme:"dark",autoplay:true,loop:true,background:#08142a,
  controls:{chapter:{bind:"index"},progress:{bind:"progress"},budget:{min:0,max:512},wind:{min:-2,max:2},speed:{min:0,max:3}},
  chapters:[
    {id:"dust",title:"星尘与光点",duration:5,layout:"stage"},
    {id:"flame",title:"火焰与烟雾",duration:5,layout:"stage"},
    {id:"rain",title:"雨线",duration:5,layout:"stage"},
    {id:"snow",title:"雪片",duration:5,layout:"stage"},
    {id:"sand",title:"风沙",duration:5,layout:"stage"},
    {id:"shards",title:"碎屑",duration:5,layout:"stage"},
    {id:"pulse",title:"能量脉冲与拖尾",duration:5,layout:"stage"},
    {id:"blast",title:"爆散与扩散",duration:5,layout:"stage"},
    {id:"network",title:"数据流与空间连接",duration:5,layout:"stage"},
    {id:"reform",title:"溶解与重构",duration:5,layout:"stage"}
  ]
}
on tick(_dt){particles=fx.count(budget)}
sky(d){return mix(#030911,#123055,0.51+0.47*d.y)}
on view(_a){
  camera{eye:vec3(0.0,0.0,7.1),look:vec3(0.0),fov:39deg}
  sun{dir:normalize(vec3(-0.6,0.8,0.7)),color:vec3(3.1,2.6,2.1),ambient:1.15}
  grade{bloom:0.18,vignette:0.47,saturation:1.11}
  let time=progress*5.0*speed
  if chapter==0{
    for i in 0..particles{
      let p=fx.source(3,vec3(0.0),vec3(4.24,0.0,0.0),vec3(0.0),i)
      let c=mix(#7edbff,#ffc276,n.hash(i*6))
      mount fx.Dot(yaw(time*0.35)*p,0.045+0.11*n.hash(i),c*2.4,0.69+0.31*cos(f32(i)+time*3.3))
    }
  }
  if chapter==1{mount fx.Fire(particles,time+0.24,vec3(0.0,-1.68,0.0))}
  if chapter>=2 && chapter<=5{mount fx.Weather(chapter-2,particles,time,vec3(wind,0.0,0.0))}
  if chapter==6{
    for i in 0..min(10,particles){
      let a=TAU*f32(i)/10.0
      let color=mix(#7cf1ff,#ff994f,n.hash(i))
      mount fx.Pulse(vec3(-3.57,0.0,0.0),vec3(3.57,0.0,0.0),vec3(0.0,1.55*cos(a),1.55*sin(a)),time*0.44+a,color*2.6)
    }
  }
  if chapter==7{mount fx.Burst(particles,time+0.35,vec3(0.0,0.36,0.0),4.68)}
  if chapter==8 && particles>0{mount fx.Network(particles,time)}
  if chapter==9{mount fx.Reform(particles,time/5.0)}
  let number=chapter+1
  text(vec2(51.0,40.0),13.0,vec4(#72dce5,1.0),LEFT,"S T U D I E S    /    {number}  —  10")
  text(vec2(48.0,65.0),28.0,vec4(#fff6df,1.0),LEFT,"光迹与气流")
  text(vec2(hud_size().x-48.0,42.0),14.0,vec4(#a7c6da,1.0),RIGHT,"粒子预算   {particles}")
}
