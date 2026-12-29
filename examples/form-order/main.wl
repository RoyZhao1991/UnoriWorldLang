// 形态与秩序  •  A live study in two materials
// The thermal cells are in SI units. The moving type is a visualization.
// It has its own law, independent of the two thermal capacities.
use heat from "std/solid"
use c from "std/contact"
use rules from "std/rules"
use motion from "std/motion"
use stock from "std/stock"
use form from "std/form"
use noise from "std/noise"
program "形态与秩序" {tick_rate:60hz}
universe {adaptive:false}

const N:i32=12288
const ROOM:f32=24.0
const GRAVITY:vec3=vec3(0.0,-9.81,0.0)
const REST:motion.Point=motion.Point{pos:vec3(0.0)}
input aspect:f32=1.7777778
input paused:bool=false
input lift:f32=1.6
input finish:i32=0
input gap:bool=false
output hot:f32=ROOM
output cold:f32=ROOM
output flow:f32=0.0
output area:f32=0.0
output status:i32=0
output fault:bool=false
output degree:i32=24
output force:f32=0.0
output reference:f32= -9.81
output excursion:f32=0.0
output ballY:f32=0.0
output wide:bool=true
output power:f32=16.0
output flight:i32= -1
output mode:i32=3
output beat:i32=0
output coating:f32=0.0
state lastLift:f32=1.6
state points:[motion.Point;N]=[REST;N]
imprint shape[N] from "copy.shape" fit profile field 768
imprint order[N] from "copy.order" profile field 768
imprint figure[N] from "reading.value" morph 480ms profile field 768

network transfer(source:heat.Cell,plate:heat.Cell,air:heat.Bath,watts:f32){
  body source,plate
  environment air
  advance tick
  retain source=ROOM,plate=ROOM
  inject source=watts
  probe across(source,plate)
  solve source,plate,across
  publish hot=source,cold=plate,flow=across,area=across_info.area
}

presentation {
  version:1,lang:"zh-CN",brand:"字  场    /    GLYPH LAB",subtitle:"01    —    热与运动",
  font:"Unori Sans 02",
  fonts:[{family:"Unori Sans 02",weight:500,src:"fonts/UnoriSans02-B.woff2"},
         {family:"Unori Sans 02",weight:550,src:"fonts/UnoriSans02-C.woff2"}],
  theme:"dark",accent:#a0e4db,foreground:#f8f6ee,background:#061020,autoplay:true,loop:true,
  controls:{aspect:{bind:"aspect"},paused:{bind:"paused"},
    lift:{label:"上升加速度",min:0.4,max:3.2,unit:" m/s²"},
    finish:{label:"表面",min:0,max:3},gap:{label:"移开散热片"}},
  chapters:[{id:"cycle",duration:24,layout:"feature",kicker:"12,288  PARTICLES    /    24 s",title:"形态与秩序",
    nodes:[
      {id:"copy",kind:"text",flow:{leading:1.55},rich:[
        {text:"「"},{id:"shape",text:"形",font:"Unori Sans 02",weight:550,color:#ffc47a},
        {text:"」散开，聚成「"},{id:"order",text:"序",font:"Unori Sans 02",weight:550,color:#91eee8},
        {text:"」，再化作热源读数。"}]},
      {id:"finish",kind:"group",layout:"row",nodes:[
        {id:"auto",kind:"action",weight:550,action:"set",changes:{finish:0},active:"values.finish",equals:0,label:"自动"},
        {id:"alloy",kind:"action",weight:550,action:"set",changes:{finish:1},active:"values.finish",equals:1,label:"金属"},
        {id:"quartz",kind:"action",weight:550,action:"set",changes:{finish:2},active:"values.finish",equals:2,label:"玻璃"},
        {id:"wave",kind:"action",weight:550,action:"set",changes:{finish:3},active:"values.finish",equals:3,label:"水纹"}
      ]},
      {id:"accel",kind:"control",control:"lift",step:0.1},
      {id:"reading",kind:"text",flow:{keepUnits:true},rich:[
        {text:"热源  "},{id:"value",text:"{outputs.degree}",font:"Unori Sans 02",weight:550,color:#ffc47a,reserveDigits:2},
        {text:" °C     "},{text:"散热片  "},{text:"{outputs.cold}",format:{decimals:1,suffix:" °C"},color:#91eee8,weight:550}]},
      {id:"trace",kind:"chart",if:"outputs.wide",type:"line",title:"近 8 秒温度",unit:"°C",duration:0,
        maxHeight:0.2,labels:false,format:{decimals:1},
        series:[{key:"hot",label:"热源",color:#ffb869},{key:"cold",label:"散热片",color:#71e5dd}],
        history:{record:"record",every:1s,count:9,nowLabel:"现在"}},
      {id:"bottom",kind:"group",layout:"row",nodes:[
        {id:"contact",kind:"control",control:"gap"},
        {id:"heating",kind:"text",color:#ffc47a,rich:[{text:"输入 "},{text:"{outputs.power}",format:{decimals:0,suffix:" W"}}]}]},
      {id:"error",kind:"text",if:"outputs.fault",text:"本步未解，保留上次读数。代码 {outputs.status}"}
    ]}]
}

// Two touching faces, with a switchable gap. The network infers the
// interface, its area and the exposed area of each cell on every change.
fn heatStep(){
  let h=vec3(0.03,0.008,0.02)
  let liftY=if gap {0.016} else {0.0}
  let a=heat.mass(c.Box{center:vec3(0.0,-h.y,0.0),half:h},6.0,2.8)
  let b=heat.mass(c.Box{center:vec3(0.0,h.y+liftY,0.0),half:h},180.0,8.0)
  power=if beat<540 {16.0} else {0.0}
  let r=transfer(a,b,heat.Bath{temperature:ROOM,film:44.0,contact:0.0009},power)
  status=r.status
  fault=status!=0
  if !fault{
    degree=i32(floor(hot+0.5))
    record()
  }
}
fn fly(dt:f32){
  // A control change launches one flight. Further changes steer it.
  if flight>=0{flight+=1}
  if flight>=225{flight= -1}
  if flight<0 && (beat==300 || lift!=lastLift){flight=0}
  // Renew lift during free fall or capture without resetting velocity.
  if flight>=80 && lift!=lastLift{flight=1}
  lastLift=lift
  let release=flight>=0
  let off=rules.release()
  let pin=rules.Vector{active:!release,value:vec3(0.0)}
  // Release the override before the guide takes over. Preserve momentum.
  let rise=rules.Vector{active:release && flight<80,value:vec3(0.0,lift,0.0)}
  let thrust=rules.resolve3(GRAVITY,off,rise,pin)
  let earth=rules.resolve3(GRAVITY,off,off,off)
  mode=thrust.source
  force=thrust.value.y
  reference=earth.value.y
  // The small sphere falls under gravity. Each drop starts at rest.
  // Elastic bounce after 1 s, exact parabolic arcs on both sides.
  let since=f32(beat%120)/60.0
  let fall=min(since,2.0-since)
  ballY=0.5*earth.value.y*fall*fall
  excursion=0.0
  if release{
    let pull=smoothstep(1.62,3.48,f32(flight)/60.0)
    for i in 0..N{
      var p=points[i]
      if flight==0{
        let angle=noise.hash2(i,9)*6.283185
        let speed=0.45+noise.hash2(i,8)*1.65
        p.velocity=vec3(speed*cos(angle),noise.hash2(i,5)*1.55-0.85,speed*sin(angle))
      }
      let next=motion.guide(p,vec3(0.0),vec3(0.0),thrust.value,pull,6.0,dt)
      points[i]=next
      excursion=max(excursion,dot(next.pos,next.pos))
    }
    excursion=sqrt(excursion)
  }
}
fn look(t:f32)->f32{
  if finish!=0{return f32(finish-1)}
  return smoothstep(2.2,4.6,t)+smoothstep(10.4,12.9,t)-2.0*smoothstep(20.5,23.3,t)
}
on tick(dt){
  let t=f32(beat)/60.0
  if !paused{
    heatStep()
    fly(dt)
    beat=(beat+1)%1440
  }
  let target=look(t)
  coating=if paused {target} else {coating+clamp(target-coating,-dt*1.9,dt*1.9)}
  wide=aspect>1.1
}

// A halo and a polished reference bead occupy different depth planes.
mesh Halo{
  form.loopTube(vec3(0.0),vec3(3.65,0.0,0.0),vec3(0.0,3.65,0.0),0.009,0.001)
  seal()
}
mesh Orb{
  var last= -1
  for j in 0..33{
    let a=f32(j)*PI/32.0
    last=form.turn(last,vec2(-cos(a),max(0.0001,sin(a))),64)
  }
  seal()
}
material Metal{
  surface(f){
    let uv=f.world.xy
    let wave=sin(4.7*uv.y-1.2*uv.x+f.tint.w)
    let n=normalize(f.normal+vec3(0.11*f.local.x,0.2*wave,0.0))
    let trace=smoothstep(0.84,0.995,wave)
    return Surface{albedo:f.tint.xyz,metal:0.96,normal:n,rough:0.17,clearcoat:0.47,
      anisotropy:0.3,glow:f.tint.xyz*(0.13+0.35*trace)}
  }
}
// Closed, round lentils. The assembled surface and individual droplets
// share a continuous field, so specular bands follow an entire stroke.
mesh Pearl{
  let front=vert_full(vec3(0.0,0.0,1.0),vec3(0.0,0.0,1.0),vec2(0.5))
  let back=vert_full(vec3(0.0,0.0,-1.0),vec3(0.0,0.0,1.0),vec2(0.5))
  for j in 0..10{
    let a=TAU*f32(j)/10.0
    let p=vec3(cos(a),sin(a),0.0)
    let index=vert_full(p,vec3(0.0,0.0,1.0),p.xy*0.5+vec2(0.5))
    if j>0{
      tri(front,index-1,index)
      tri(back,index,index-1)
    }
    if j==9{
      tri(front,index,back+1)
      tri(back,back+1,index)
    }
  }
}
uniform phase:vec4=vec4(0.0)
// One glyph plane for all droplets. Measure the same signed distance
// across overlapping faces, in the actual text run's aspect ratio.
uniform sheet:vec4=vec4(0.0)
uniform widthAxis:vec4=vec4(0.0)
fn outline(f:Fragment)->vec4{
  if phase.w<=0.0{return vec4(0.0,0.0,0.0,1.0)}
  let from=f.world-sheet.xyz
  let uv=vec2(dot(from,widthAxis.xyz),-from.y/sheet.w)+vec2(0.5)
  var g=vec4(0.0)
  if widthAxis.w<0.5{g=sample_field(shape_field,768,uv)}
  else if widthAxis.w<1.5{g=sample_field(order_field,768,uv)}
  else{g=sample_field(figure_field,768,uv)}
  let d=g.z*sheet.w
  let fill=clamp(0.5+d/max(0.00001,f.pixelSpan),0.0,1.0)
  let n=vec2(g.x,-g.y)
  let bevel=1.0-smoothstep(0.0,phase.z*0.109,d)
  return vec4(n*(bevel*phase.w),0.0,mix(1.0,fill,phase.w))
}
fn polish(q:vec3,edge:vec2,separate:f32,local:vec3)->vec3{
  let a=1.45*q.y-0.77*q.x+0.54*sin(q.x*1.46+q.z)
  let b=1.3*q.x+0.48*q.y+0.45*cos(1.25*q.y-q.z)
  let face=vec3(0.28*sin(b)+0.09*cos(a),0.42*cos(a)+0.13*sin(b),1.0)
  return normalize(face+vec3(edge*0.86,0.0)+local*(0.008*(1.0-phase.w)+separate*1.27))
}
material Satin two_sided{
  surface(f){
    let q=vec3(f.world.xy,phase.x*TAU/6.0)
    let cut=outline(f)
    let edge=cut.xy
    let n=polish(q,edge,phase.y,f.local)
    let band=sin(q.y*1.92-q.x*0.93+0.63*sin(q.x+q.z))
    let w=0.5+0.5*band
    let base=mix(#d27d35,#ffe3a1,w)
    let line=smoothstep(0.93,1.0,band)
    return Surface{opacity:cut.w,albedo:base,normal:n,rough:0.26,metal:0.92,clearcoat:0.14,anisotropy:0.42,
      glow:base*(0.19+0.39*line+1.84*phase.y+0.29*length(edge))}
  }
}
material Glass medium{
  surface(f){
    let q=vec3(f.world.xy,f.world.y*0.42)
    let cut=outline(f)
    let edge=cut.xy
    let n=polish(q,edge,phase.y,f.local)
    let band=0.5+0.5*sin(1.86*q.y-1.25*q.x+0.74*sin(1.63*q.x))
    let caustic=pow(band,5.0)
    let glow=vec3(0.19,8.9,21.3)+vec3(2.8,32.0,36.0)*caustic+vec3(9.0,58.0,78.0)*length(edge)
    return Medium{coverage:cut.w,normal:n,ior:1.52,thickness:phase.z*0.089,rough:0.173,phase: -0.36,
      absorption:vec3(12.8,2.6,0.9),scattering:glow+vec3(0.4,29.0,48.0)*phase.y}
  }
}
material Liquid two_sided{
  surface(f){
    let a=2.14*f.world.x+3.05*f.world.y+phase.x*1.8
    let b=1.41*f.world.x-2.34*f.world.y+phase.x*1.2
    let cut=outline(f)
    let edge=cut.xy
    let ripple=vec3(0.32*cos(a)+0.4*sin(b),0.44*cos(b)+0.3*sin(a),1.0)
    let n=normalize(ripple+vec3(edge,0.0)+f.local*(0.008*(1.0-phase.w)+phase.y*1.26))
    let col=mix(#00517a,#29e4bc,0.5+0.5*cos(a+0.78*sin(b)))
    return Surface{opacity:cut.w,normal:n,albedo:col,metal:0.54,rough:0.2,glow:col*(0.29+1.26*phase.y)+vec3(0.36,0.86,1.05)*length(edge),
      film_weight:1.0,film_rough:0.08,film_normal:n,film_depth:vec3(0.18,0.038,0.02)}
  }
}
material Spark{
  surface(f){
    let hot=1.0-smoothstep(0.1,1.0,length(f.local.xy))
    return Surface{albedo:vec3(0.0),normal:f.normal,unlit:true,glow:f.tint.xyz*(0.27+hot*3.2)}
  }
}
sky(d,lighting){
  if lighting{
    let key=1.0-smoothstep(0.05,0.24,abs(d.y-0.21*d.x-0.16))
    let side=1.0-smoothstep(0.04,0.15,abs(d.x+0.42))
    return #24385a+#ffecc8*key*2.45+#abcfff*side*1.53
  }
  let p=d.xy-vec2(0.17,0.02)
  let glow=exp(-18.0*dot(p,p))
  let mist=exp(-48.0*dot(p+vec2(-0.1,0.15),p+vec2(-0.1,0.15)))
  return #030917+#103357*glow+#083f4b*mist
}
part instrument(t:f32,fall:f32){
  let z=vec3(0.0,0.0,1.0)
  let axis=vec3(1.0,0.0,0.0)
  place Halo with stock.Lamp at transform(vec3(0.0,0.0,-0.98),NO_ROTATION,vec3(1.0)) tint vec4(#2d6277,1.0)
  place Halo with stock.Lamp at transform(vec3(0.0,0.0,-4.8),axis_angle(z,0.32+0.17*sin(t*TAU/12.0))*axis_angle(axis,1.39),vec3(1.28)) tint vec4(#2b5b75,1.0)
  for j in 0..120{
    let angle=TAU*f32(j)/120.0
    let u=vec3(cos(angle),sin(angle),0.0)
    let v=if j%10==0 {1.0} else {0.0}
    let pulse=pow(max(0.0,cos(angle+t*TAU/12.0)),18.0)
    let col=mix(#31516b,#b7e8eb,v*0.72+pulse*0.7)
    place stock.Block with stock.Lamp at transform(u*3.89-z*1.0,axis_angle(z,angle),vec3(0.024+0.078*v,0.011,0.01)) tint vec4(col,1.0)
  }
  let path=vec3(4.34,2.4525,0.02)
  for j in 0..11{
    let y=0.4905*f32(j)
    let dash=if j%5==0 {0.093} else {0.036}
    mount stock.Neon(path+vec3(0.11,-y,0.0),vec3(dash,0.009,0.008),#cf9660)
  }
  mount stock.Neon(path-vec3(0.0,2.4525,0.0),vec3(0.008,2.4525,0.008),#876e54)
  mount stock.Neon(path-vec3(0.0,5.125,0.0),vec3(0.28,0.021,0.02),#ffb561)
  place Orb with Metal at transform(path+vec3(0.0,fall,0.0),NO_ROTATION,vec3(0.22)) tint vec4(#ff9c33,t)
}
on view(alpha){
  camera{eye:vec3(0.0,0.0,20.0),look:vec3(0.0),fov:28.072487deg,near:0.08,range:80.0}
  let cool=1.0-abs(coating-1.0)
  sun{dir:normalize(vec3(0.44,0.72,0.67)),color:vec3(1.72)+vec3(0.35,1.73,2.46)*cool,ambient:0.76+0.45*cool}
  grade{bloom:0.16,exposure:1.02,vignette:0.19}
  if shape_status==1 && order_status==1 && figure_status==1 && shape_fit.w>0.0{
    let t=(f32(beat)+if paused {0.0} else {alpha})/60.0
    // The text column ends at the left constraint in a wide layout.
    let right=if aspect>1.1 {max(0.95,shape_fit.x+shape_fit.z)} else {shape_fit.x+shape_fit.z}
    let span=vec2((right-shape_fit.x)*aspect,shape_fit.w)
    let aim=vec2((shape_fit.x+right)*0.5,shape_fit.y+shape_fit.w*0.5)
    let origin=vec3((aim-vec2(0.5))*vec2(aspect,-1.0)*10.0,0.0)
    let scale=min(span.x,span.y)*1.02
    let center=origin-vec3(0.26*scale,0.0,0.0)
    mount instrument(t,ballY) at transform(center,NO_ROTATION,vec3(scale))
    let yawWord=yaw(0.19*cos(t*TAU/8.0))
    let mixWord=smoothstep(5.2,8.28,t)
    let stream=smoothstep(12.1,14.4,t)-smoothstep(15.2,17.4,t)
    let number=smoothstep(14.5,17.2,t)
    let close=smoothstep(20.4,23.64,t)
    // All control weights are frame constants. Only moving particles need paths.
    let released=smoothstep(0.0,2.14,excursion)
    let swirl=released*released
    let sweep=max(0.0,sin(close*PI))
    let cloud=max(released,max(4.0*mixWord*(1.0-mixWord),max(sweep,max(stream,4.0*number*(1.0-number)))))
    let twist=axis_angle(vec3(0.0,0.0,1.0),-0.47)
    let drift=vec3(0.0,0.083*sin(t*TAU/4.0),0.0)
    let loosen=smoothstep(0.0,0.45,cloud)
    let hue=mix(#ffad42,#49daff,smoothstep(0.0,1.0,coating))
    let shapeSize=vec2(5.0,-5.0*shape_box.w/(shape_box.z*aspect))
    let orderSize=vec2(5.0,-5.0*order_box.w/(order_box.z*aspect))
    let figureSize=vec2(6.0,-6.0*figure_box.w/(figure_box.z*aspect))
    let showFigure=number>0.5 && close<0.5
    let showOrder=mixWord>0.5 && number<=0.5
    let dim=if showFigure {figureSize} else {if showOrder {orderSize} else {shapeSize}}
    let set=if showFigure {2.0} else {if showOrder {1.0} else {0.0}}
    let settled=if showFigure {smoothstep(0.83,1.0,figure_progress)} else {1.0}
    let lock=settled*(1.0-smoothstep(0.0,0.10,cloud))
    sheet=vec4(center+drift*scale,-dim.y*scale)
    widthAxis=vec4((yawWord*vec3(1.0,0.0,0.0))/(dim.x*scale),set)
    phase=vec4(t,cloud,scale,lock)
    for i in 0..N{
      let v=noise.hash2(i,2)
      let first=(shape[i].xy-vec2(0.5))*shapeSize
      var coords=first
      var p=shape_profile[i]
      if mixWord>0.0{
        coords=mix(coords,(order[i].xy-vec2(0.5))*orderSize,mixWord)
        p=mix(p,order_profile[i],mixWord)
      }
      if number>0.0{
        coords=mix(coords,(figure[i].xy-vec2(0.5))*figureSize,number)
        p=mix(p,figure_profile[i],number)
      }
      if close>0.0{
        coords=mix(coords,first,close)
        p=mix(p,shape_profile[i],close)
      }
      let rad=p.w*1.82
      let xy=coords
      let z=(1.0-lock)*0.095*sin(0.9*xy.x+0.68*xy.y)
      var pos=vec3(xy,z)
      var rot=NO_ROTATION
      var s=rad*(-dim.y)*scale
      var stretch=0.0
      let lane=f32(i%11)/11.0
      if cloud>0.0{
        let h=noise.hash2(i,3)
        let rank=1.0-f32(i)/f32(N)
        let turn=TAU*rank*1.68+0.87*t+lane*0.78
        let ct=cos(turn)
        let st=sin(turn)
        let weave=lane*TAU+turn*2.0
        let spread=1.82+0.75*sin(PI*rank)+0.35*sin(weave)+0.062*(h-0.5)
        let slopeR=0.75/3.36*cos(PI*rank)+0.7*cos(weave)
        let tangent=vec3(ct*slopeR-st*spread,4.54/(1.68*TAU)+0.6*ct,st*slopeR+ct*spread)
        var flow=twist*tangent
        var plume=vec3(0.0)
        if released>0.0{
          let loose=points[i].pos
          let ribbon=vec3(ct*spread,(rank-0.5)*4.54+0.6*st+0.78*(lane-0.5),st*spread)
          plume=mix(loose*vec3(0.5,0.54,0.81),loose*vec3(0.014,0.056,0.022),swirl)
          pos=mix(pos,twist*ribbon,swirl)+plume
        }
        // Follow each woven strand with its analytic tangent.
        if stream>0.0{
          let b=TAU*rank+0.65*t
          let thread=TAU*lane+3.0*b+0.36*t
          let cb=cos(2.0*b)
          let sb=sin(2.0*b)
          let cx=cos(3.0*b+0.38*t)
          let sx=sin(3.0*b+0.38*t)
          let cw=cos(thread)
          let sw=sin(thread)
          let radius=1.97+0.88*cx+0.24*cw+0.045*(v-0.5)
          let knot=vec3(radius*cb,radius*sb,0.89*sx+0.27*sw)
          let derivative= -2.64*sx-0.72*sw
          let strand=vec3(derivative*cb-2.0*radius*sb,derivative*sb+2.0*radius*cb,2.67*cx+0.81*cw)
          pos=mix(pos,knot+plume,stream)
          flow=mix(flow,strand,stream)
        }
        if sweep>0.0{
          let arc=turn*3.0+TAU*lane+t*0.9
          let ca=cos(arc)
          let sa=sin(arc)
          let arch=vec3(2.45*ct,1.62*st+0.35*sa,1.95*sin(turn+lane)+0.35*ca)
          let tangentA=vec3(-2.45*st,1.62*ct+1.05*ca,1.95*cos(turn+lane)-1.05*sa)
          pos=mix(pos,arch+plume,sweep*sweep)
          flow=mix(flow,tangentA,sweep*sweep)
        }
        s=mix(rad*(-dim.y),0.0064+0.0054*v+0.016*pow(h,10.0),loosen)*scale
        stretch=cloud*cloud*(0.32+7.2*(1.0-v)*(1.0-v))
        let orient=rotation_between(vec3(1.0,0.0,0.0),normalize(flow))
        rot=slerp(NO_ROTATION,orient,cloud)
      }
      let moving=yawWord*pos+drift
      let ext=vec3(s*(1.0+stretch),s,s*(0.0001+0.16*(1.0-lock)+0.84*cloud))
      let pose=transform(center+moving*scale,yawWord*rot,ext)
      let coat=vec4(1.0)
      let selector=clamp(0.5+0.105*xy.x+0.099*xy.y+0.016*(v-0.5),0.01,0.99)
      if cloud*cloud>0.15+2.15*v{
        let a=TAU*noise.hash2(i,1)
        let blue=mix(#3939ed,hue,0.51+0.47*cos(TAU*lane+0.72*t))
        let spark=mix(blue,#e3fff5,0.27+0.26*sin(8.0*a))
        draw Pearl with Spark at pose tint vec4(spark,1.0)
      }else if coating<selector{
        draw Pearl with Satin at pose tint coat
      }else if coating<1.0+selector{
        draw Pearl with Glass at pose tint coat
      }else{
        draw Pearl with Liquid at pose tint coat
      }
    }
  }
}
