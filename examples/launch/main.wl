use s from "std/stock"
use form from "std/form"
use m from "std/motion"
use morph from "std/morph"
use mech from "std/mechanics"
use n from "std/noise"
use art from "./targets.wl"
use lens from "./optics.wl"
use studio from "../shared/studio.wl"
program "星环 · 光年 50  /  ORBITAL OPTICS" {tick_rate:60hz,triangles:1500000,frame_ms:16.6,aspect:1.7777778}
input chapter:i32=0
input progress:f32=0.0
input reverseTitle:bool=false
input shell:i32=0
input pull:f32=1.0
input mass:f32=1.2
input damping:f32=7.0
input gravity:f32=0.0
input snapRadius:f32=0.0
input nearField:i32=92
input midField:i32=84
input farField:i32=73
input budget:i32=1536
output lettering:vec3=vec3(0.0)
output speed:vec3=vec3(0.0)
output opened:f32=0.0
output held:bool=false
presentation {
  theme:"dark", autoplay:true, loop:true, accent:"#f3c688",
  controls:{
    chapter:{bind:"index"}, progress:{bind:"progress"},
    reverseTitle:{label:"交换标题"}, shell:{label:"镜身材质",min:0,max:2},
    pull:{label:"拆解距离",min:0.15,max:1.25}, budget:{min:128,max:1536},
    nearField:{label:"中心",min:1,max:100}, midField:{label:"中间",min:1,max:100}, farField:{label:"边缘",min:1,max:100},
    mass:{label:"字重",min:0.25,max:8}, damping:{label:"阻尼",min:0.2,max:24},
    gravity:{label:"文字重力",min:0,max:30,unit:"m/s²"},snapRadius:{label:"吸附距离",min:0,max:0.1,unit:"m"}
  },
  objects:[
    {id:"title",kind:"text",controls:["reverseTitle","mass","damping","gravity","snapRadius"]},
    {id:"objective",kind:"model",controls:["pull","shell"]},
    {id:"resolution",kind:"chart",controls:["nearField","midField","farField"]}
  ],
  chapters:[
    {id:"field",title:"星尘",duration:5,layout:"stage"},
    {id:"type",title:"铸字",duration:8,layout:"stage"},
    {id:"aperture",title:"光圈",duration:5,layout:"stage"},
    {id:"lens",title:"光年 50",duration:7,layout:"stage"},
    {id:"parts",title:"镜组分解",duration:7,layout:"stage"},
    {id:"curve",title:"分辨率",duration:8,layout:"stage"},
    {id:"return",title:"重聚",duration:6,layout:"stage"}
  ]
}

const AXIS:vec3=vec3(0.0,0.0,1.0)
const RIGHTV:vec3=vec3(1.0,0.0,0.0)
const INK:vec4=vec4(#ecece5,1.0)
const GOLD:vec4=vec4(#efc282,1.0)
const FAINT:vec4=vec4(#a3b8ca,1.0)
state letter:m.Point=m.Point{pos:vec3(0.0)}
state grab:vec3=vec3(0.0)
state drag:i32=0
state spin:f32=0.0
state pitch:f32=0.0
state zoom:f32=1.0
state variant:bool=false
state materialIndex:i32=0
state select:i32=0
state adjustment:vec3=vec3(0.0)
state explode:f32=0.0

fn time()->f32{return f32(chapter)+progress}
fn rev()->bool{return reverseTitle!=variant}
fn score(j:i32)->i32{
  if j==0{return clamp(nearField+i32(adjustment.x),1,100)}
  if j==1{return clamp(midField+i32(adjustment.y),1,100)}
  return clamp(farField+i32(adjustment.z),1,100)
}
fn rotateZ(a:f32)->quat{return axis_angle(AXIS,a)}
fn valueChange(d:f32){
  let amt=f32(clamp(score(select)+i32(d),1,100)-score(select))
  if select==0{adjustment.x+=amt}
  else{if select==1{adjustment.y+=amt}else{adjustment.z+=amt}}
}
on key "KeyC" down{materialIndex=(materialIndex+1)%3}
on key "KeyT" down{variant=!variant}
on key "Digit1" down{select=0}
on key "Digit2" down{select=1}
on key "Digit3" down{select=2}
on key "Equal" down{valueChange(3.0)}
on key "Minus" down{valueChange(-3.0)}
on key "Digit0" down{spin=0.0;pitch=0.0;zoom=1.0;adjustment=vec3(0.0)}
on pointer down(p,_button){
  let world=vec3(p*1.69/zoom,0.0)
  let d=abs(world-letter.pos)
  if chapter<2 && d.x<1.64 && d.y<0.82{
    drag=1
    grab=letter.pos
  }else{
    if chapter==5 && progress>0.55{
      select=clamp(i32(floor(world.x/1.16+1.5)),0,2)
      drag=3
    }else{drag=2}
  }
}
on pointer move(_p,d){
  if drag==1{
    grab=clamp(grab+vec3(d*1.69/zoom,0.0),vec3(-1.05,-0.57,0.0),vec3(1.05,0.69,0.0))
  }
  if drag==2{spin+=d.x*2.4;pitch=clamp(pitch-d.y*2.0,-1.1,1.1)}
  if drag==3{valueChange(round(d.y*110.0))}
}
on pointer up(_p,_button){drag=0}
on pointer wheel(d){zoom=clamp(zoom*exp(-0.07*d),0.77,1.55)}
on tick(dt){
  let t=time()
  held=drag==1
  let k=if held{940.0}else{51.0}
  let damp=if held{43.0}else{damping}
  let aim=if held{vec3(mech.snap(grab.x,0.25,snapRadius),mech.snap(grab.y,0.25,snapRadius),0.0)}else{vec3(0.0)}
  letter=m.Point{pos:letter.pos,velocity:letter.velocity-vec3(0.0,gravity*dt,0.0)}
  letter=morph.spring(letter,aim,max(0.25,mass),k,max(0.2,damp),dt)
  letter=morph.collide(letter,vec3(0.0,1.0,0.0),-0.58,0.38)
  lettering=letter.pos
  speed=letter.velocity
  opened=clamp(pull,0.0,1.25)*smoothstep(4.02,4.71,t)*(1.0-smoothstep(5.34,5.78,t))
  explode=smoothstep(1.53,1.72,t)*(1.0-smoothstep(1.72,1.955,t))
}
mesh Stroke{
  form.bezel(translate(vec3(0.0)),vec3(0.5,0.047,0.039),0.028,0.009,4)
  crease(29deg)
}
material Metal{
  surface(f){
    return Surface{normal:f.normal,albedo:f.tint.xyz,rough:0.23,metal:0.87,clearcoat:0.36}
  }
}
sky(d,lighting){
  if lighting{return studio.backdrop(d,true)}
  let glow=saturate(1.0-1.45*length(d.xy-vec2(0.12,0.04)))
  return mix(#050913,#1d3042,glow*glow)
}
fn pen(i:i32,alt:bool)->vec4{return if alt{art.penAAt(i)}else{art.penBAt(i)}}
fn fracture(i:i32)->vec3{
  let v=morph.direction(i*948+2)
  return explode*(v*0.64+vec3(0.0,0.14,0.0))
}
fn inscription(t:f32,amount:f32){
  let alt=rev()
  let count=if alt{art.A}else{art.B}
  let root=yaw(sin((t-1.33)*4.85)*0.34)
  for i in 0..count{
    let path=pen(i,alt)
    let v=path.zw-path.xy
    let turn=axis_angle(morph.direction(i+194),explode*2.4)
    let center=vec3(0.5*(path.xy+path.zw),0.0005*f32(i))
    let pose=transform(letter.pos+root*(center+fracture(i)),root*turn*rotateZ(atan2(v.y,v.x)),vec3(length(v)+0.065,amount,amount))
    draw Stroke with Metal at pose tint vec4(#efbe80,1.0)
  }
}
fn colorway()->vec3{
  let k=(shell+materialIndex)%3
  if k==1{return #98603a}
  if k==2{return #c1cdd5}
  return #283e52
}
fn model(t:f32)->Transform{
  let k=smoothstep(3.03,3.81,t)*(1.0-smoothstep(5.2,5.68,t))
  let a=k*(-0.67+0.15*sin(3.87*t)-0.37*opened)
  let b=k*(0.19+0.09*sin(t*4.4))
  let orientation=yaw(a)*axis_angle(RIGHTV,b)*rotateZ(-0.21*k)
  return transform(vec3(0.0,0.065,0.0),orientation,vec3(1.0-0.21*opened))
}
fn star(i:i32,t:f32)->vec3{
  let dir=morph.direction(i+214)
  let birth=if t>6.0{t-7.0}else{t}
  return rotateZ(birth*0.76)*vec3(dir.x*3.1,dir.y*1.67,dir.z)*(0.54+0.87*n.hash(i+16))
}
fn bar(i:i32)->vec3{
  let p=art.dataAt(i)
  return vec3(p.x,-0.84+1.77*f32(score(i32(p.w)))*0.01*p.y,p.z)
}
fn point(i:i32,t:f32,body:Transform)->vec3{
  let v=morph.direction(i+725)
  let curve=0.38*v
  let first=if rev(){art.lastAt(i)}else{art.firstAt(i)}
  if t>=5.68{
    let p=morph.arc(bar(i),first.xyz,curve,(t-6.03)*1.79)
    return morph.arc(p,star(i,t),v*0.55,(t-6.75)*4.0)
  }
  if t<1.0{
    return morph.arc(star(i,t),letter.pos+first.xyz,0.45*v,(t-0.10)*1.50)
  }
  let last=if rev(){art.firstAt(i)}else{art.lastAt(i)}
  if t<2.82{
    let r=mix(first.xyz,last.xyz,smoothstep(1.01,1.29,t))
    let pulse=smoothstep(1.29,1.42,t)*(1.0-smoothstep(1.89,2.16,t))
    let p=letter.pos+yaw(sin((t-1.33)*4.85)*0.34*pulse)*(r+fracture(i32(last.w)))
    return morph.arc(p,art.badgeAt(i).xyz,curve,(t-2.11)*1.57)
  }
  let q=art.productAt(i)
  let shellPoint=transform_point(body,q.xyz+lens.shift(i32(q.w),opened))
  if t<5.0{return morph.arc(art.badgeAt(i).xyz,shellPoint,curve,(t-3.0)*1.96)}
  return morph.arc(shellPoint,bar(i),curve,(t-5.10)/0.58)
}
fn caption(t:f32){
  let pale=vec4(#9eb6ce,1.0)
  rect(vec2(44.0,37.0),vec2(22.0,2.0),GOLD,1.0)
  text(vec2(78.0,31.0),12.0,GOLD,LEFT,"O R B I T A L    /    O P T I C S")
  text(vec2(1235.0,31.0),13.0,FAINT,RIGHT,"L Y    5 0     ·     1   :   1.4")
  if t<1.0{
    text(vec2(640.0,546.0),17.0,INK,CENTER,"星   环   光   学")
    text(vec2(640.0,579.0),11.0,pale,CENTER,"O R B I T A L      /      L E N S     S Y S T E M")
  }else{if t<2.0{
    text(vec2(640.0,564.0),16.0,INK,CENTER,"拖动文字，松手观察回弹")
    text(vec2(640.0,598.0),12.0,pale,CENTER,"T   交换字样")
  }else{if t<3.0{
    text(vec2(640.0,564.0),21.0,INK,CENTER,"七叶光圈")
    text(vec2(640.0,598.0),12.0,pale,CENTER,"S E V E N    B L A D E S")
  }else{if t<5.0{
    text(vec2(46.0,91.0),42.0,INK,LEFT,"光年 50")
    if t<4.0{
      text(vec2(48.0,160.0),15.0,GOLD,LEFT,"50 mm   /   F1.4")
      text(vec2(48.0,190.0),14.0,pale,LEFT,"大光圈定焦镜头")
    }else{
      text(vec2(48.0,160.0),15.0,GOLD,LEFT,"五组光学结构")
      text(vec2(48.0,190.0),14.0,pale,LEFT,"四枚镜片与一组光圈叶片")
    }
    text(vec2(640.0,607.0),14.0,FAINT,CENTER,"拖动旋转       滚轮缩放       C   切换材质       0   复位")
  }else{if t<6.45{
    let alpha=smoothstep(5.52,5.78,t)*(1.0-smoothstep(6.03,6.35,t))
    let c=vec4(INK.xyz,alpha)
    text(vec2(48.0,84.0),23.0,c,LEFT,"画面分辨率")
    text(vec2(48.0,127.0),13.0,vec4(pale.xyz,alpha),LEFT,"线对 / 毫米    ·    演示数据")
    for j in 0..3{
      let x=640.0+247.46*f32(j-1)
      let v=score(j)
      let tint=if j==select{vec4(GOLD.xyz,alpha)}else{c}
      text(vec2(x,487.0-3.77*f32(v)),22.0,tint,CENTER,"{v}")
      if j==0{text(vec2(x,552.0),15.0,tint,CENTER,"中心")}
      if j==1{text(vec2(x,552.0),15.0,tint,CENTER,"中间")}
      if j==2{text(vec2(x,552.0),15.0,tint,CENTER,"边缘")}
    }
    line(vec2(286.0,541.0),vec2(994.0,541.0),1.0,vec4(pale.xyz,0.5*alpha))
    text(vec2(640.0,605.0),13.0,vec4(pale.xyz,alpha),CENTER,"上下拖动柱形调整数据，或按 1 / 2 / 3 选择后用 + / − 调整")
  }else{
    text(vec2(640.0,564.0),16.0,INK,CENTER,"星环光学     /     光年 50")
  }}}}}
}
on view(_a){
  let t=time()
  let focus=1.0-smoothstep(5.20,5.58,t)+smoothstep(6.70,7.0,t)
  let cam=yaw(-spin*focus)*axis_angle(RIGHTV,-pitch*focus)
  let factor=mix(1.0,zoom,focus)
  camera{eye:cam*(AXIS*(5.20/factor)),look:vec3(0.0),fov:36deg,near:0.025,range:50.0}
  sun{dir:normalize(vec3(-0.62,0.65,0.52)),color:vec3(1.55,1.42,1.24),ambient:0.97,shadow_range:10.0}
  grade{bloom:0.11,vignette:0.29,exposure:1.0,saturation:1.05}
  light{at:vec3(1.85,1.15,1.55),color:vec3(4.6,6.4,9.0),radius:4.2,size:0.4}
  light{at:vec3(-1.78,-0.94,0.21),color:vec3(8.1,4.2,1.55),radius:4.0,size:0.6}
  light{at:vec3(-0.43,1.48,-1.73),color:vec3(3.7,5.5,8.0),radius:4.9,size:0.3}
  let textAmount=smoothstep(1.28,1.41,t)*(1.0-smoothstep(2.02,2.16,t))
  if textAmount>0.015{inscription(t,textAmount)}
  let body=model(t)
  let solid=smoothstep(3.44,3.69,t)*(1.0-smoothstep(5.0,5.24,t))
  if solid>0.006{
    mount lens.Objective(opened,colorway()) at transform(body.pos,body.rot,body.scale*solid)
  }
  let particles=1.0-smoothstep(0.55,1.0,max(textAmount,solid))
  if particles>0.0{
    // Ten full brightness cycles across the seven chapters close the loop.
    let pulse=TAU*fract(t*10.0/7.0)
    let total=clamp(budget,128,art.COUNT)
    let graph=smoothstep(5.4,5.7,t)*(1.0-smoothstep(6.01,6.36,t))
    // Count samples independently for each bar. Keep source IDs on the way
    // out, and fade the unneeded samples only while the chart is visible.
    var carry=vec3(99.0)
    for k in 0..total{
      let i=morph.slot(k,total,art.COUNT)
      let p=point(i,t,body)
      let a=n.hash(i+107)
      let lightness=0.57+0.43*sin(0.31*f32(i)+pulse)
      let gold=mix(vec3(2.7,1.52,0.42),vec3(2.89,2.2,1.45),a)
      let hue=if a>0.80{vec3(0.61,1.67,2.51)}else{gold}
      var shown=1.0
      if graph>0.0{
        let j=i32(art.dataAt(i).w)
        let prev=if j==0{carry.x}else{if j==1{carry.y}else{carry.z}}
        let amount=prev+f32(score(j))
        let next=if amount>=100.0{amount-100.0}else{amount}
        if j==0{carry.x=next}else{if j==1{carry.y=next}else{carry.z=next}}
        if amount<100.0{shown=1.0-graph}
      }
      let tone=if i32(art.dataAt(i).w)==select{gold}else{vec3(0.45,1.40,2.2)}
      let col=mix(hue,tone,graph)
      let r=mix(0.026+0.020*a,0.042,graph)*sqrt(f32(art.COUNT)/f32(total))
      if shown>0.0{
        draw s.Panel with morph.Spark at transform(p,cam,vec3(r)) tint vec4(col,particles*shown*(0.67+0.33*lightness))
      }
    }
  }
  caption(t)
}
