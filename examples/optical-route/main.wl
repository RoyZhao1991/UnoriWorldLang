// Parallel layers. Locations in mm. Angles measured from the interface normal.
use light from "std/fermat"
use stock from "std/stock"
use noise from "std/noise"
program "折射  /  两点之间" {tick_rate:60hz}

struct Layer {index:f32,depth:f32}
network route(air:Layer,glass:Layer,water:Layer,distanceX:f32){
  fixed source=0.0
  fixed target=distanceX
  node entry,exit
  potential first(source,entry)=light.path(air.index,air.depth)
  potential middle(entry,exit)=light.path(glass.index,glass.depth)
  potential last(exit,target)=light.path(water.index,water.depth)
  solve entry,exit
}

input reach:i32=132
input index:f32=1.62
input aspect:f32=1.7777778
input elapsed:f32=0.0
output entry:f32=0.0
output exit:f32=0.0
output airAngle:f32=0.0
output glassAngle:f32=0.0
output waterAngle:f32=0.0
output residual:f32=0.0
output status:i32=0
output updates:i32=0
imprint number[4608] from "caption.angle" to "angles.air" fit morph 360ms

presentation {
  version:1,lang:"zh-CN",theme:"dark",brand:"光学实验室    /    OPTICS LAB",subtitle:"02     光程与折射",
  accent:#ffbd72,foreground:#f3f9fc,background:#07142a,autoplay:true,loop:true,
  controls:{
    elapsed:{bind:"elapsed"},aspect:{bind:"aspect"},
    reach:{min:20,max:180,label:"水平距离",unit:" mm"},
    index:{min:1.30,max:1.90,label:"玻璃折射率"}
  },
  chapters:[{id:"travel",title:"光走哪条路？",kicker:"空气    /    玻璃    /    水",layout:"feature",duration:24,
    nodes:[
      {id:"caption",kind:"text",size:1.04,flow:{keepUnits:true,leading:1.6,balance:true},
        rich:[{text:"要抵达水中的目标，光须以 "},
          {id:"angle",text:"{outputs.airAngle}",format:{decimals:1,suffix:"°"},reserveDigits:5,color:#ffbd72,weight:750},
          {text:" 的入射角射向玻璃。虚线标出界面法线。"}]},
      {id:"distanceKnob",kind:"control",control:"reach"},
      {id:"densityKnob",kind:"control",control:"index",step:0.01},
      {id:"angles",kind:"chart",type:"column",title:"各段光线与法线的夹角",unit:"°",duration:0,format:{decimals:1},
        rows:[{key:"air",label:"空气",value:"{outputs.airAngle}",color:#ffbd72},
          {key:"glass",label:"玻璃",value:"{outputs.glassAngle}",color:#9f9eff},
          {key:"water",label:"水",value:"{outputs.waterAngle}",color:#52e5eb}]}
    ]}
  ]
}

const AIR:f32=32.0
const GLASS:f32=36.0
const WATER:f32=40.0
@on_change fn measure(){
  updates+=1
  let r=route(Layer{index:1.0,depth:AIR},Layer{index:index,depth:GLASS},
    Layer{index:1.333,depth:WATER},f32(reach))
  status=r.status
  residual=r.residual
  if status==0{
    entry=r.entry
    exit=r.exit
    airAngle=atan2(entry,AIR)/1deg
    glassAngle=atan2(exit-entry,GLASS)/1deg
    waterAngle=atan2(f32(reach)-exit,WATER)/1deg
  }
}
on start {measure()}
on tick(_dt){measure()}

sky(d,lighting){
  if lighting{return #39475b}
  let a=distance(vec2(0.18,-0.05),d.xy)
  return mix(#050d1e,#173052,1.0-smoothstep(0.0,0.47,a))
}
material Clear blend two_sided {
  surface(f){
    let rim=pow(1.0-abs(dot(f.normal,f.view)),2.0)
    let color=f.tint.xyz
    return Surface{normal:f.normal,albedo:color,rough:0.19,metal:0.22,
      glow:color*(0.24+rim),opacity:0.19+0.4*rim}
  }
}
part line(a:vec3,b:vec3,r:f32,c:vec3){
  place stock.Pipe with stock.Lamp at transform((a+b)*0.5,rotation_between(vec3(0.0,1.0,0.0),normalize(b-a)),vec3(r,distance(a,b)*0.5,r)) tint vec4(c,1.0)
}
part slab(top:f32,bottom:f32,c:vec3){
  let y=0.5*(top+bottom)
  let half=0.5*(top-bottom)
  place stock.Block with Clear at transform(vec3(0.0,y,0.0),NO_ROTATION,vec3(104.0,half,37.0)) tint vec4(c,1.0)
  for j in 0..2{
    let s=f32(j*2-1)
    mount line(vec3(-104.0,top,37.0*s),vec3(104.0,top,37.0*s),0.24,c*1.5)
    mount line(vec3(104.0*s,top,-37.0),vec3(104.0*s,top,37.0),0.24,c*1.5)
    for k in 0..2{
      let z=f32(k*2-1)*37.0
      mount line(vec3(s*104.0,top,z),vec3(s*104.0,bottom,z),0.19,c)
    }
  }
}
part trace(a:vec3,b:vec3,c:vec3,t:f32){
  mount line(a,b,0.72,c*3.0)
  mount line(a,b,0.36,#fffad0*4.0)
  for j in 0..6{
    let u=fract(0.30*t+f32(j)/6.0)
    let size=0.56+0.65*sin(u*3.14159265)
    mount stock.Neon(mix(a,b,u),vec3(size),c*4.5)
  }
}
part sample(t:f32,d:f32,u:f32,v:f32,angle:f32){
  let amber=#ffae50
  let lilac=#a993ff
  let blue=#22edf8
  let h=AIR+GLASS+WATER
  let first=0.5*h-AIR
  let second=first-GLASS
  let floorY=-0.5*h
  mount slab(first,second,#747bff)
  mount slab(second,floorY,#00aece)
  mount stock.Plate(vec3(0.0,floorY-2.2,0.0),vec3(106.0,2.1,39.0),#193656)
  mount stock.Neon(vec3(0.0,floorY,37.0),vec3(104.0,0.26,0.26),blue)
  for i in 0..21{
    let x=10.0*f32(i-10)
    mount line(vec3(x,floorY+0.1,-37.0),vec3(x,floorY+0.1,37.0),0.13,#228496)
    let size=if i%5==0 {3.4} else {1.55}
    mount stock.Neon(vec3(x,first,37.2-size),vec3(0.18,0.16,size),#c4c6ff)
  }
  for j in 0..7{
    let z=f32(j-3)*10.0
    mount line(vec3(-104.0,floorY+0.1,z),vec3(104.0,floorY+0.1,z),0.13,#228496)
  }
  let x0=-0.5*d
  let a=vec3(x0,0.5*h,0.0)
  let b=vec3(x0+u,first,0.0)
  let c=vec3(x0+v,second,0.0)
  let goal=vec3(x0+d,floorY,0.0)
  for j in 0..15{
    let dy=f32(j-7)*4.0
    mount stock.Neon(b+vec3(0.0,dy,0.0),vec3(0.22,1.1,0.22),#d8dcff)
  }
  for j in 0..24{
    let theta=angle*f32(j)/24.0
    let phi=angle*f32(j+1)/24.0
    let start=b+vec3(-sin(theta)*17.0,cos(theta)*17.0,0.0)
    let end=b+vec3(-sin(phi)*17.0,cos(phi)*17.0,0.0)
    mount line(start,end,0.27,amber*1.8)
  }
  mount trace(a,b,amber,t)
  mount trace(b,c,lilac,t*0.65)
  mount trace(c,goal,blue,t*0.75)
  mount stock.Neon(a,vec3(1.9),amber*5.0)
  mount stock.Neon(b,vec3(1.45),#fff6d6*5.0)
  mount stock.Neon(c,vec3(1.45),#dbffff*4.0)
  mount stock.Neon(goal,vec3(2.3),blue*5.0)
  for j in 0..36{
    let spin=f32(j)*0.17453293
    let q=vec3(sin(spin),0.0,cos(spin))
    mount stock.Neon(goal+q*7.0+vec3(0.0,0.56,0.0),vec3(0.54),blue*1.85)
  }
}

fn project(uv:vec2,z:f32)->vec3{
  return vec3((uv-vec2(0.5))*vec2(aspect,-1.0)*(10.0-0.5*z),z)
}
on view(_alpha){
  camera{eye:vec3(0.0,0.0,20.0),look:vec3(0.0),fov:28.072487deg,near:0.08,range:80.0}
  sun{dir:normalize(vec3(0.18,0.71,0.65)),color:vec3(1.26),ambient:0.56}
  grade{bloom:0.125,exposure:1.05,vignette:0.18}
  if number_status==1 && number_fit.w>0.0 && status==0{
    let mid=number_fit.xy+number_fit.zw*0.5
    let span=min(number_fit.z*aspect,number_fit.w)
    let origin=project(mid+vec2(0.0,0.115*span),0.0)
    let pose=axis_angle(vec3(1.0,0.0,0.0),0.345)*yaw(-0.46+0.11*sin(elapsed*0.2617994))
    mount sample(elapsed,f32(reach),entry,exit,airAngle*1deg) at transform(origin,pose,vec3(span*0.043))
    let width=0.68*span
    let height=width*number_box.w/(number_box.z*aspect)
    let amber=if number_selected {#fffbe4} else {#ffb363}
    for i in 0..len(number){
      let pt=number[i]
      let h=noise.hash2(i,1)
      let offset=(pt.xy-vec2(0.5))*vec2(width/aspect,height)
      let p=project(mid+vec2(0.0,-0.314*span)+offset,span*(h-0.5)*0.5)
      let size=width*0.022*(0.42+0.64*pt.z)
      mount stock.Neon(p,vec3(size,size,1.55*size),amber*(0.8+h))
    }
  }
}
