// Optical distances in millimetres. A datum has three visual forms.
use stock from "std/stock"
use noise from "std/noise"
use morph from "std/morph"
program "一束光的去向" {tick_rate:60hz}

optics pane slab {
  front:0.0,back:20.0,receiver:40.0,ior:1.5,
  center:vec2(0.0),half:vec2(32.0,14.0)
}
input elapsed:f32=0.0
input aspect:f32=1.7777778
input angle:i32=42
output passed:i32=0
output reflected:i32=0
output revisions:i32=0
imprint dots[4096] from "copy.reading" to "bars.direct" fit

presentation {
  version:1,theme:"dark",brand:"光学实验室    /    OPTICS",subtitle:"01     能量分配",
  accent:#70e2d6,foreground:#f3f8f8,background:#061424,autoplay:true,loop:true,
  controls:{
    elapsed:{bind:"elapsed"},aspect:{bind:"aspect"},
    angle:{min:0,max:60,label:"入射角",unit:"°"}
  },
  chapters:[
    {id:"pane",title:"一束光的去向",kicker:"01    /    无镀膜玻璃     n = 1.50",duration:12,layout:"feature",
      nodes:[
        {id:"copy",kind:"text",lang:"zh-CN",size:1.11,flow:{keepUnits:true,balance:true,leading:1.62,units:["份"]},
          rich:[{text:"每 1,000 份入射光能中，有 "},
            {id:"reading",text:"{outputs.passed}",weight:800,color:#70e2d6,reserveDigits:3},
            {text:" 份直接穿过玻璃，其余在两道界面发生反射。"}]},
        {id:"tilt",kind:"control",control:"angle"},
        {id:"bars",kind:"chart",type:"column",unit:"份",duration:0,
          rows:[{key:"direct",label:"首次透射",value:"{outputs.passed}",color:#70e2d6},
                {key:"other",label:"界面反射",value:"{outputs.reflected}",color:#ffbc66}]}
      ]}
  ]
}

@on_change fn measure(){
  let a=f32(angle)*1deg
  let d=vec3(sin(a),0.0,cos(a))
  let p=pane(vec2(0.0),d)
  passed=i32(round(1000.0*pane_transmission(p,d)))
  reflected=1000-passed
  revisions+=1
}
on start {measure()}
on tick(dt){measure()}

sky(d,lighting){
  let glow=1.0-smoothstep(0.0,0.84,distance(d.xy,vec2(0.32,0.06)))
  return mix(#030d1b,#0a3646,glow)
}

fn projectPoint(uv:vec2,z:f32)->vec3{
  return vec3((uv-vec2(0.5))*vec2(aspect,-1.0)*(10.0-z),z)
}
fn inBox(r:vec4,q:vec2)->vec3{
  return projectPoint(r.xy+r.zw*q,0.0)
}
on view(_alpha){
  camera{eye:vec3(0.0,0.0,10.0),look:vec3(0.0),fov:53.130102deg,near:0.02,range:60.0}
  if dots_status==1 && dots_fit.w>0.0 {
    let base=dots_fit.xy+0.5*dots_fit.zw
    let width=0.86*aspect*dots_fit.z
    let height=0.86*dots_fit.w
    let t=elapsed
    let phase=6.283185*t/12.0
    let hue=if dots_selected {#dbfff7} else {#6dedde}
    for i in 0..len(dots){
      let g=dots[i]
      let x=noise.hash2(i,1)
      let y=noise.hash2(i,2)
      let h=noise.hash2(i,3)
      let j=noise.hash2(i,4)
      let tilt=0.24*sin(phase+0.125*g.w)
      let z=(h-0.5)*width*0.72-sin(tilt)*(g.x-0.5)*width*10.0
      let offset=(g.xy-vec2(0.5))*vec2(width/aspect,height)
      let raised=projectPoint(base+offset,z)+vec3(tilt*(h-0.5)*width,0.0,0.0)
      let a=6.283185*x+phase*2.0
      let ring=width*(0.13+0.39*y)
      let swirl=projectPoint(base+vec2(cos(a)*ring/aspect,0.47*sin(a)*ring),2.0*h-1.0)
      let startPoint=inBox(dots_box,g.xy)
      let endPoint=inBox(dots_target,vec2(0.06+0.88*x,0.04+0.92*y))
      let send=saturate((t-4.6-j*0.8)/1.45)
      let land=saturate((t-6.5-j*0.6)/1.9)
      let back=saturate((t-9.05-j*0.35)/0.8)
      let rise=saturate((t-10.3-j*0.32)/1.38)
      let bend=width*vec3(1.5*(x-0.5),3.8*(h-0.5),2.0*y)
      let scatter=morph.arc(raised,swirl,bend*0.65,send)
      let arrive=morph.arc(scatter,endPoint,bend,land)
      let lift=morph.arc(arrive,startPoint,bend*0.16,back)
      let point=morph.arc(lift,raised,bend,rise)
      let scale=1.0-0.87*(land-rise)
      let s=width*0.041*scale*(0.65+0.65*g.z)
      let tint=mix(#18749c,hue,saturate(1.28*h+0.22*(1.0-g.y)))
      mount stock.Neon(point,vec3(s,s,2.1*s),tint*(0.62+1.44*y))
    }
  }
}
