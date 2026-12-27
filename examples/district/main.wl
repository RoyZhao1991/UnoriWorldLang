use site from "site.wl"
use s from "std/stock"
use n from "std/noise"
use g from "std/geometry"
use palette from "std/finishes"
use mechanics from "std/mechanics"
program "湾岸美术馆  /  建筑漫游" {tick_rate:60hz,frame_ms:16.6,triangles:650000,lod_px:0.72,aspect:1.7777778}
input chapter:i32=0
input progress:f32=0.0
input floors:i32=site.COUNT
input rise:f32=site.PITCH
input span:f32=site.ENTRY
input screenType:i32=0
input hour:f32=-1.0
input lamps:bool=true
input moving:bool=true
input look:f32=0.0
input zoom:f32=1.0
input path:f32=-1.0
input kind:i32=0
input target:i32=4
input fraction:f32=0.0
input wet:f32=0.0
input wear:f32=0.08
input frosted:bool=false
input thickness:f32=0.10
input physics:i32=1
input overrideMass:f32=0.38
input overrideGrip:f32=0.2
input overrideBounce:f32=0.45
input overrideDrag:f32=0.15
input aperture:f32=0.0
input labels:bool=true
presentation {
  brand:"BAY",theme:"dark",autoplay:false,background:#091f32,
  controls:{
    chapter:{bind:"index"},progress:{bind:"progress"},
    floors:{label:"标准层数",unit:"层",min:3,max:9},rise:{label:"层高",unit:"m",min:3.2,max:5.0},
    span:{label:"入口跨度",unit:"m",min:7.0,max:10.0},screenType:{min:0,max:1},
    hour:{label:"夜色",min:-1,max:1},look:{min:-1.2,max:1.2},zoom:{min:0.45,max:1.6},
    path:{min:-1.0,max:3.0},kind:{min:0,max:14},target:{min:0,max:14},fraction:{min:0,max:1},
    wet:{min:0,max:1},wear:{min:0,max:1},thickness:{min:0.01,max:0.6,unit:"m"},
    physics:{min:0,max:2},overrideMass:{min:0.001,max:10.0,unit:"kg"},overrideGrip:{min:0,max:1},
    overrideBounce:{min:0,max:1},overrideDrag:{min:0,max:2},aperture:{min:0,max:12}
  },
  objects:[
    {id:"city",kind:"group",controls:["hour","lamps","moving"]},
    {id:"gallery",kind:"building",parent:"city",controls:["floors","rise","span"]},
    {id:"sunshade",kind:"part",parent:"gallery",controls:["screenType"]},
    {id:"sculpture",kind:"model",parent:"gallery",controls:["kind","target","fraction","wet","wear"]},
    {id:"letters",kind:"text",parent:"gallery",controls:["kind","target","fraction","wet","wear"]},
    {id:"beads",kind:"particles",parent:"gallery",controls:["kind","target","fraction","physics","overrideMass"]},
    {id:"cameraRig",kind:"camera",controls:["look","zoom","path","aperture","labels"]}
  ],
  chapters:[
    {id:"bay",title:"滨水片区",duration:9s,layout:"stage",focus:"city"},
    {id:"terrace",title:"旋转楼板与遮阳构件",duration:8s,layout:"stage",focus:"sunshade"},
    {id:"foyer",title:"穿过主入口",duration:7s,layout:"stage",focus:"gallery"},
    {id:"detail",title:"室内展品与材料",duration:10s,layout:"stage",focus:"sculpture"}
  ]
}
output storeys:i32=6
output floorPitch:f32=3.9
output gate:f32=7.3
output roof:f32=29.0
output errorCode:i32=0
output variant:i32=0
output sampleId:i32=0
output mass:f32=0.87
output friction:f32=0.27
output restitution:f32=0.35
output drag:f32=0.12
output mixAmount:f32=0.0
output eye:vec3=vec3(0.0)
output anchor:vec3=vec3(0.0)
output visibleLabel:bool=true
output night:f32=0.32
output exposure:f32=1.0
output pointCount:i32=0
state orbit:f32=0.0
state incline:f32=0.0
state lens:f32=1.0
state held:bool=false
state localFloors:i32=0
state localRise:f32=0.0
state alternate:bool=false
state localHour:f32=-1.0
state localFinish:i32=-1
state hidden:bool=false
state phase:f32=0.0
state bead:vec2=vec2(0.0)
state route:f32=0.0
state aim:vec3=vec3(0.0)
uniform dusk:f32=0.32
uniform intensity:f32=0.0
uniform clock:f32=0.0
uniform choice:i32=0
uniform nextChoice:i32=4
uniform transition:f32=0.0
uniform wetness:f32=0.0
uniform age:f32=0.08
uniform glassKind:i32=2
uniform depth:f32=0.1
const AMBER:vec3=#ffbd72
const IVORY:vec3=#f3e6cc
const WATER:vec3=#0c3f50
const INK:vec3=#142837
const ART:vec3=vec3(0.0,2.64,1.92)

material Solid{surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz,rough:0.62}}}
material Concrete{
  surface(f){
    let grain=n.value3(f.world*4.8)-0.5
    let fine=1.0-smoothstep(0.02,0.11,f.pixelSpan)
    let p=f.world.xz
    let seam=smoothstep(0.484,0.498,max(abs(fract(p.x*0.5)-0.5),abs(fract(p.y*0.5)-0.5)))*fine
    let ink=f.tint.xyz*(1.0+0.11*grain-0.14*seam)
    return Surface{normal:f.normal,albedo:ink,rough:0.39,height:0.0008*(grain-seam)*fine}
  }
}
material Green{
  surface(f){
    let c=f.tint.xyz*(0.74+0.37*n.value3(f.world*1.6))
    return Surface{normal:f.normal,albedo:c,rough:0.83,scatter:vec3(0.19,0.41,0.11)}
  }
}
material Trim{surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz,rough:0.25,metal:0.72,anisotropy:0.45,grain:f.world.y}}}
material Strip{
  surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz,glow:f.tint.xyz*(0.16+intensity*2.8),rough:0.29}}
}
material Curtain{
  surface(f){
    let u=if abs(f.normal.z)>0.6{f.world.x}else{f.world.z}
    let a=vec2(u*0.59,f.world.y/3.25)
    let line=fract(a)
    let window=smoothstep(0.012,0.042,min(line.x,1.0-line.x))*smoothstep(0.03,0.11,line.y)
    let shade=n.hash2(i32(floor(a.x)),i32(floor(a.y)))
    let warm=window*intensity*(0.06+0.55*smoothstep(0.33,0.57,shade))
    let base=mix(#081d29,#225368,window*(0.5+0.46*shade))
    return Surface{normal:f.normal,albedo:base,glow:AMBER*warm,metal:0.37,rough:0.16,clearcoat:0.91}
  }
}
material Highrise{
  surface(f){
    let u=if abs(f.normal.z)>0.6{f.world.x}else{f.world.z}
    let uv=vec2(u/2.42,(f.world.y-0.65)/3.25)
    let cell=fract(uv)
    let varies=n.hash2(i32(floor(uv.x)),i32(floor(uv.y)))
    let edge=smoothstep(0.04,0.13,min(cell.x,1.0-cell.x))*smoothstep(0.14,0.28,cell.y)
    let detail=1.0-smoothstep(0.27,0.99,f.pixelSpan)
    let frame=edge*(1.0-abs(f.normal.y))
    let lampGlow=frame*intensity*smoothstep(0.61,0.93,varies)*(0.38+0.35*detail)
    let tint=mix(f.tint.xyz,#173446,frame*mix(0.33,0.86,detail))
    return Surface{normal:f.normal,albedo:tint,glow:mix(AMBER,#84c6ff,varies*0.48)*lampGlow,metal:frame*0.51,rough:0.32}
  }
}
material BayWater{
  surface(f){
    let p=f.world.xz
    let small=n.value2(p*vec2(0.88,6.1)+vec2(clock*0.33,clock*0.26))-0.5
    let wave=n.value2(p*vec2(0.25,2.4)+vec2(clock*0.22,clock*0.39))-0.5
    let normal=normalize(vec3(0.025*small,1.0,0.058*wave+0.024*small))
    return Surface{normal:normal,albedo:WATER,metal:0.39,rough:0.13,mirror:0.93}
  }
}
material Piece{
  surface(f){
    let a=palette.sample(choice,f,age)
    let b=palette.sample(nextChoice,f,age)
    return palette.transition(a,b,transition,wetness)
  }
}
material Vitrine medium{
  surface(f){return palette.dielectric(glassKind,f,depth)}
}
material Specimen medium{
  surface(f){return palette.dielectric(choice,f,depth)}
}
material Mica blend two_sided{
  surface(f){return Surface{normal:f.normal,albedo:#afdbe8,opacity:0.24,rough:0.36,scatter:vec3(0.43)}}
}
sky(d,lighting){
  let elevation=smoothstep(-0.045,0.58,d.y)
  let horizon=mix(#b0d8fc,#294568,dusk)
  let zenith=mix(#387ac0,#04122a,dusk)
  let sunDir=normalize(vec3(-0.58,0.24,-1.0))
  let halo=pow(max(0.0,dot(d,sunDir)),26.0)
  let disc=smoothstep(0.99961,0.99979,dot(d,sunDir))
  let radiance=mix(horizon,zenith,elevation)+AMBER*(halo*1.4+disc*7.0)*(1.0-dusk)
  if lighting{return radiance*(1.34-0.61*dusk)}
  let cloud=n.fbm2(d.xz/(max(0.05,d.y)+0.15)*vec2(1.4,4.5),3)
  return radiance+mix(#ffede0,#3f526b,dusk)*smoothstep(0.45,0.74,cloud)*0.33
}

fn block(p:vec3,h:vec3,color:vec3){place s.Block with Solid at Transform{pos:p,scale:h} tint vec4(color,1.0)}
fn strip(p:vec3,h:vec3,color:vec3){place s.Block with Strip at Transform{pos:p,scale:h} tint vec4(color,1.0)}
fn tree(p:vec3,size:f32,id:i32){
  let t=transform(p,yaw(n.hash(id)*TAU),vec3(size))
  place site.Trunk with Solid at t tint vec4(#60473a,1.0)
  place site.Grove with Green at t tint vec4(mix(#1f604d,#699141,n.hash(id+2)),1.0)
}
world{
  require(site.supports(site.ENTRY) && site.ENTRY<=10.0,"entrance span must be at least 7.0 m for two 0.4 m supports and 6.2 m clear width, maximum 10.0 m")
  require(site.valid(site.COUNT,site.PITCH),"check floor count 3..9 and floor height 3.2..5.0 metres")
  place s.Block with BayWater at Transform{pos:vec3(0.0,-0.06,32.0),scale:vec3(212.0,0.06,150.0)}
  place site.Terrace with Concrete at translate(vec3(0.0,0.34,0.0)) tint vec4(#c7c4b2,1.0)
  place site.Lobby with Curtain at translate(vec3(0.0,site.DECK,0.0))
  block(vec3(0.0,0.36,50.0),vec3(3.2,0.43,34.0),#7b6451)
  block(vec3(0.0,0.14,-77.0),vec3(164.0,0.22,51.0),#455862)
  for side in 0..2{
    let dir=f32(side)*2.0-1.0
    block(vec3(dir*77.0,0.14,14.0),vec3(37.0,0.22,44.0),#445354)
    for j in 0..14{
      let z=f32(j)*4.7+18.0
      block(vec3(dir*3.03,1.31,z),vec3(0.055,0.51,0.055),INK)
      strip(vec3(dir*3.03,1.81,z),vec3(0.085,0.068,0.085),AMBER)
    }
    strip(vec3(dir*3.03,1.66,50.0),vec3(0.035,0.038,33.0),AMBER)
    strip(vec3(dir*3.03,0.59,50.0),vec3(0.21,0.036,33.0),AMBER)
    for j in 0..6{
      let z=f32(j)*4.7-11.0
      let x=dir*18.56
      block(vec3(x,1.05,z),vec3(1.34,0.24,1.34),#baa997)
      tree(vec3(x,1.28,z),0.84+0.37*n.hash(3*j+11),side*30+j)
    }
    for j in 0..3 {
      tree(vec3(dir*(8.6+f32(j)*3.8),0.82,13.7),0.86+n.hash(j+44)*0.23,j)
    }
    for j in 0..15{
      let z=f32(j)*5.1-21.0
      tree(vec3(dir*42.2,0.36,z),0.9+0.63*n.hash(j*17),j+55)
      block(vec3(dir*52.0,0.43,z),vec3(6.0,0.09,2.44),#29363b)
      strip(vec3(dir*52.0,0.54,z),vec3(0.066,0.014,1.16),IVORY)
    }
    for j in 0..12{
      let z=f32(j%4)*20.0-15.0
      let x=dir*(65.0+f32(j/4)*19.0)
      let h=1.8+11.0*n.hash(j+side*13)
      place s.Block with Highrise at Transform{pos:vec3(x,h+0.35,z),scale:vec3(6.8,h,6.0)} tint vec4(#72909e,1.0)
    }
    for j in 0..10{
      let x=4.9+f32(j)*0.56
      block(vec3(dir*x,3.0,-4.5),vec3(0.074,2.17,0.19),#dca46d)
    }
  }
  for i in 0..63{block(vec3(0.0,0.8,17.3+f32(i)*1.03),vec3(3.16,0.02,0.50),#a6815d)}
  for i in 0..75{
    let c=site.towerAt(i)
    let h=site.towerSize(i)
    place s.Block with Highrise at Transform{pos:c,scale:h} tint vec4(mix(#567681,#c0c5b9,n.hash(5*i)),1.0)
    place s.Block with Solid at Transform{pos:c+vec3(0.0,h.y+0.5,0.0),scale:vec3(0.68*h.x,0.52,0.68*h.z)} tint vec4(#466477,1.0)
    strip(c+vec3(0.0,h.y-0.8,h.z),vec3(h.x,0.066,0.07),AMBER)
  }
  for i in 0..42{
    let x=f32(i-21)*6.1
    tree(vec3(x,0.36,-28.2),1.14+n.hash(i+2)*0.26,i+83)
  }
  place site.Stand with Concrete at translate(vec3(0.0,0.82,1.92)) tint vec4(#d9d7ca,1.0)
  place site.Halo with Strip at translate(vec3(0.0,1.39,1.92)) tint vec4(AMBER,1.0)
  place site.Halo with Strip at translate(vec3(0.0,0.89,1.92)) tint vec4(AMBER,1.0)
  place site.Drop with Vitrine at Transform{pos:vec3(-1.61,1.49,1.36),scale:vec3(0.52)}
  place site.Drop with Mica at Transform{pos:vec3(1.59,1.5,1.24),scale:vec3(0.44)}
  for i in 0..2{
    let x=if i==0{-1.61}else{1.59}
    place site.Stand with Trim at Transform{pos:vec3(x,0.82,1.31),scale:vec3(0.42,0.36,0.42)} tint vec4(#d7a671,1.0)
  }
}
on key "KeyN" down{localHour=if night>0.5{0.0}else{1.0}}
on key "KeyB" down{alternate=!alternate}
on key "KeyL" down{localFloors=if storeys>=9{3}else{storeys+1}}
on key "KeyH" down{localRise=if floorPitch>=4.95{3.2}else{min(5.0,floorPitch+0.3)}}
on key "KeyM" down{localFinish=(sampleId+1)%15}
on key "KeyT" down{hidden=!hidden}
on key "KeyR" down{
  localFloors=0;localRise=0.0;alternate=false
  localHour=-1.0;localFinish=-1;hidden=false
  orbit=0.0;incline=0.0;lens=1.0
}
on pointer down(_p,_b){held=true}
on pointer up(_p,_b){held=false}
on pointer move(_p,d){if held{orbit=clamp(orbit-2.4*d.x,-1.2,1.2);incline=clamp(incline-d.y*1.8,-0.23,0.38)}}
on pointer wheel(d){lens=clamp(lens*exp(d*0.09),0.65,1.4)}

fn routeEye(u:f32)->vec3{
  let p0=vec3(35.0,31.0,77.0)
  let p1=vec3(-21.0,12.0,45.0)
  let p2=vec3(0.0,2.55,18.0)
  let p3=vec3(0.0,2.34,7.83)
  if u<1.0 {return g.cubic(p0,vec3(18.0,27.0,70.0),vec3(-21.0,15.5,56.0),p1,u)}
  if u<2.0 {return g.cubic(p1,vec3(-21.0,8.5,34.0),vec3(0.0,2.68,24.0),p2,u-1.0)}
  return g.cubic(p2,vec3(0.0,2.42,12.0),vec3(0.0,2.32,7.83),p3,u-2.0)
}
fn trackCamera(){
  route=if path>=0.0{clamp(path,0.0,3.0)}else{min(3.0,f32(chapter)+progress)}
  let center=mix(vec3(0.0,roof*0.45,0.0),ART-vec3(0.0,0.30,0.0),smoothstep(1.0,2.11,route))
  let offset=routeEye(route)-center
  let height=incline*length(offset)
  let vector=yaw(orbit+look)*offset+vec3(0.0,height,0.0)
  eye=center+vector*(lens*zoom*(1.0+max(0.0,roof-30.0)*0.025*(1.0-smoothstep(0.8,1.7,route))))
  eye=vec3(eye.x,max(1.35,eye.y),eye.z)
  aim=center
  let top=site.floorFrame(storeys,floorPitch)
  anchor=if route<1.64{top*vec3(7.3,0.31,4.8)}else{if route<2.45{vec3(gate*0.5-0.2,4.58,8.65)}else{ART+vec3(0.85,0.52,0.0)}}
  let d=normalize(anchor-eye)
  let hit=mechanics.cuboid(eye-vec3(0.0,(roof+site.BASE)*0.5,0.0),d,vec3(11.0,(roof-site.BASE)*0.5,6.9))
  visibleLabel=(hit>distance(eye,anchor)-0.41) && dot(d,normalize(aim-eye))>0.72 && labels && !hidden
}
fn update(dt:f32){
  if moving{phase+=dt}
  let count=if localFloors>0{localFloors}else{floors}
  let pitch=if localRise>0.0{localRise}else{rise}
  errorCode=if !site.supports(span) || span>10.0{1}else{if !site.valid(count,pitch){2}else{0}}
  if errorCode==0{
    storeys=count
    floorPitch=pitch
    gate=span
    roof=site.floorY(storeys,floorPitch)
  }
  variant=if alternate{1-screenType}else{screenType}
  sampleId=if localFinish<0{kind}else{localFinish}
  mixAmount=saturate(fraction)
  night=if localHour>=0.0{localHour}else{if hour>=0.0{hour}else{0.52+0.36*smoothstep(0.45,1.92,f32(chapter)+progress)}}
  exposure=mix(0.98,1.26,night)
  pointCount=if lamps{9}else{0}
  let manual=palette.Response{mass:overrideMass,friction:overrideGrip,restitution:overrideBounce,drag:overrideDrag}
  let original=palette.measured(palette.METAL,0.0001)
  let a=palette.response(sampleId,0.0001,physics,original,manual)
  let b=palette.response(target,0.0001,physics,original,manual)
  mass=mix(a.mass,b.mass,mixAmount)
  friction=mix(a.friction,b.friction,mixAmount)
  restitution=mix(a.restitution,b.restitution,mixAmount)
  drag=mix(a.drag,b.drag,mixAmount)
  if moving{
    let goal=0.49+0.42*sin(phase*2.38)
    let accelerated=mechanics.spring(bead,goal,mass,8.2,drag+0.52*friction,0.0,dt)
    bead=mechanics.stop(accelerated,0.09,0.88,restitution)
  }
  trackCamera()
}
on start{update(0.0)}
on tick(dt){update(dt)}

fn structure(){
  for j in 0..2{
    let side=f32(j)*2.0-1.0
    let edge=0.5*gate
    let opening=12.86-edge
    draw s.Block with Trim at Transform{pos:vec3(side*(edge-0.2),site.DECK+2.3,8.42),scale:vec3(0.2,2.3,0.24)} tint vec4(#eeb275,1.0)
    draw s.Block with Curtain at Transform{pos:vec3(side*(edge+0.5*opening),site.DECK+2.34,7.48),scale:vec3(opening*0.5,2.34,0.17)}
    for k in 0..13{
      let x=edge+0.21+f32(k)*(opening-0.42)/12.0
      draw s.Block with Solid at Transform{pos:vec3(side*x,3.12,8.01),scale:vec3(0.045,2.25,0.24)} tint vec4(#a87545,1.0)
    }
    draw s.Block with Strip at Transform{pos:vec3(side*(edge+0.5*opening),5.02,8.11),scale:vec3(opening*0.5,0.053,0.063)} tint vec4(AMBER,1.0)
  }
  draw s.Block with Trim at Transform{pos:vec3(0.0,5.18,8.42),scale:vec3(0.5*gate,0.14,0.24)} tint vec4(#eeb275,1.0)
  for i in 0..storeys+1{
    let t=site.floorFrame(i,floorPitch)
    draw site.Floor with Concrete at t tint vec4(IVORY,1.0)
    draw site.Rail with Strip at t*translate(vec3(0.0,-0.08,0.0)) tint vec4(AMBER,1.0)
    if i<storeys{
      let shell=t*Transform{pos:vec3(0.0,0.5*floorPitch,0.0),scale:vec3(1.0,floorPitch,1.0)}
      draw site.Window with Curtain at shell
      draw site.Fins[variant] with Trim at shell tint vec4(if variant==0{#cb8848}else{#87acb5},1.0)
    }else{draw site.Crown with Trim at t tint vec4(#859893,1.0)}
  }
}
fn exhibit(){
  let rigid=transform(ART,yaw(0.18+0.29*sin(phase*0.77)),vec3(1.04))
  if (sampleId==palette.GLASS || sampleId==palette.FROST || sampleId==palette.WATER) && mixAmount==0.0{
    draw site.Exhibit with Specimen at rigid
  }else{draw site.Exhibit with Piece at rigid}
  draw site.Bay with Piece at transform(vec3(0.0,1.015,3.02),NO_ROTATION,vec3(0.29))
  for i in 0..36{
    let a=TAU*f32(i)/36.0+phase*0.55
    let r=1.41+0.07*sin(a*5.0)
    let p=ART+vec3(r*cos(a),0.32*sin(a*2.0)+bead.x-0.4,0.71*sin(a))
    draw site.Seed with Piece at Transform{pos:p,scale:vec3(0.033+0.008*sin(phase+2.0*a))}
  }
}
fn lighting(){
  let l=if lamps{0.18+0.82*night}else{0.0}
  intensity=l
  dusk=night
  clock=phase
  let d=normalize(vec3(-0.78,0.66-0.32*night,0.58))
  sun{dir:d,color:mix(vec3(3.1,2.12,1.31),vec3(0.26,0.43,0.78),night),ambient:0.82,shadow_range:71.0,source_angle:1.4deg}
  fog{color:mix(#8cbbdf,#243e67,night),density:0.00385,falloff:0.021,base:1.5,shafts:0.06}
  grade{exposure:exposure,bloom:0.085,vignette:0.34,saturation:1.06,focus:distance(eye,aim),blur:aperture}
  if eye.z>13.0{reflection{height:0.0}}
  if lamps{
    for i in 0..6{
      let x=(f32(i)-2.5)*5.2
      light{at:vec3(x,4.84,8.77),color:AMBER*8.3*l,radius:7.8,size:0.41}
    }
    let tracking=vec3(0.44*sin(phase*0.54),-1.0,-0.44)
    light{at:vec3(0.0,4.82,3.18),color:#fff1dd*7.6*l,radius:6.8,size:0.24,axis:tracking,cone:42deg}
    light{at:vec3(-1.94,3.42,2.89),color:#ffbb6a*5.6*l,radius:5.3,size:0.72}
    light{at:vec3(2.21,3.67,0.71),color:#64b5ff*7.23*l,radius:5.2,size:0.48}
  }
}
fn materialName(q:vec2,c:vec4){
  if sampleId==0{text(q,12.0,c,LEFT,"铜    /    样品质量")}
  if sampleId==1{text(q,12.0,c,LEFT,"拉丝铝    /    样品质量")}
  if sampleId==2{text(q,12.0,c,LEFT,"玻璃    /    样品质量")}
  if sampleId==3{text(q,12.0,c,LEFT,"磨砂玻璃    /    样品质量")}
  if sampleId==4{text(q,12.0,c,LEFT,"陶瓷    /    样品质量")}
  if sampleId==5{text(q,12.0,c,LEFT,"塑料    /    样品质量")}
  if sampleId==6{text(q,12.0,c,LEFT,"橡胶    /    样品质量")}
  if sampleId==7{text(q,12.0,c,LEFT,"木材    /    样品质量")}
  if sampleId==8{text(q,12.0,c,LEFT,"石材    /    样品质量")}
  if sampleId==9{text(q,12.0,c,LEFT,"织物    /    样品质量")}
  if sampleId==10{text(q,12.0,c,LEFT,"皮革    /    样品质量")}
  if sampleId==11{text(q,12.0,c,LEFT,"纸    /    样品质量")}
  if sampleId==12{text(q,12.0,c,LEFT,"液体    /    样品质量")}
  if sampleId==13{text(q,12.0,c,LEFT,"半透明树脂    /    样品质量")}
  if sampleId==14{text(q,12.0,c,LEFT,"自发光板    /    样品质量")}
}
fn captions(){
  let size=hud_size()
  let paper=vec4(#fff8e9,1.0)
  let accent=vec4(#ffd397,1.0)
  let soft=vec4(#f0f6ff,0.94)
  let dim=vec4(#0b2233,0.83)
  rect(vec2(29.0,28.0),vec2(250.0,117.0),dim,3.0)
  rect(vec2(29.0,28.0),vec2(3.0,117.0),accent,0.0)
  text(vec2(49.0,44.0),11.0,accent,LEFT,"B A Y   /   A R T   M U S E U M")
  text(vec2(47.0,65.0),29.0,paper,LEFT,"湾岸美术馆")
  text(vec2(49.0,110.0),14.0,soft,LEFT,"{storeys} 个标准层    层高 {floorPitch:.1} 米")
  if size.x>760.0{
    rect(vec2(size.x-232.0,29.0),vec2(202.0,67.0),dim,3.0)
    if route<2.45 {
      text(vec2(size.x-214.0,43.0),12.0,accent,LEFT,"建筑高度     /     ROOF")
      text(vec2(size.x-214.0,61.0),21.0,paper,LEFT,"{roof:.1} m")
    }else{
      materialName(vec2(size.x-214.0,43.0),accent)
      text(vec2(size.x-214.0,61.0),21.0,paper,LEFT,"{mass:.3} kg")
    }
  }
  let q=hud_project(anchor)
  if visibleLabel && q.z>0.0 && q.x>290.0 && q.x<size.x-50.0 && q.y>105.0 && q.y<548.0{
    let p=q.xy
    circle(p,6.5,dim)
    circle(p,3.1,accent)
    let leftward=q.x>size.x-213.0
    let dir=if leftward{-1.0}else{1.0}
    let end_=p+vec2(43.0*dir,-44.0)
    let start=end_-vec2(if leftward{151.0}else{0.0},17.0)
    line(p,end_,1.3,accent)
    rect(start,vec2(151.0,33.0),dim,2.0)
    if route<1.64{text(start+vec2(11.0,8.0),14.0,paper,LEFT,"屋顶平台  {roof:.1} m")}
    else{if route<2.45{text(start+vec2(11.0,8.0),14.0,paper,LEFT,"入口跨度  {gate:.1} m")}
    else{text(start+vec2(11.0,8.0),14.0,paper,LEFT,"展品 · 三叶结")}}
  }
  if errorCode!=0{
    rect(vec2(40.0,511.0),vec2(460.0,31.0),dim,3.0)
    if errorCode==1{text(vec2(52.0,517.0),15.0,accent,LEFT,"入口跨度须在 7 至 10 米之间，已保留原布局。")}
    else{text(vec2(52.0,517.0),15.0,accent,LEFT,"标准层数须为 3 至 9，层高须为 3.2 至 5 米。已保留原布局。")}
  }
  if size.x>850.0{
    rect(vec2(30.0,578.0),vec2(339.0,60.0),dim,3.0)
    text(vec2(44.0,587.0),13.0,soft,LEFT,"拖动旋转    滚轮缩放    N 日夜    T 标注    R 复位")
    text(vec2(44.0,610.0),13.0,soft,LEFT,"L 层数      H 层高      B 立面      M 展品材质")
  }
}
on view(_a){
  choice=sampleId
  nextChoice=target
  transition=mixAmount
  wetness=wet
  age=wear
  glassKind=if frosted{palette.FROST}else{palette.GLASS}
  depth=thickness
  camera{eye:eye,look:aim,near:0.055,range:390.0,fov:42deg}
  lighting()
  structure()
  exhibit()
  if labels && !hidden{captions()}
}
