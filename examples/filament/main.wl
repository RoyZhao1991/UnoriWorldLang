// All colour behind the title is seen in a planar mirror at z = 0.
// A moving closed tube is drawn behind the viewer. Its pattern lives in
// curve coordinates, including at both seams. No imported scene assets.
use s from "std/stock"
use form from "std/form"
program "回环   /   FILAMENT" { tick_rate:60hz, aspect:1.7777778 }
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayTriangles:10800,curve:"aces"}

state clock:f32=0.0
state running:bool=true
state drag:bool=false
state heading:f32=0.0
state tilt:f32=0.0
state scheme:i32=1
state dock:bool=true
state zoom:f32=1.0
uniform timeNow:f32=0.0
uniform hot:vec3=#ff9c48
uniform cold:vec3=#085974
uniform gold:vec3=#f7deae

on pointer down(_p,_b){drag=true}
on pointer move(_p,d){
  if drag{heading-=d.x*5.0;tilt=clamp(tilt+d.y*4.0,-1.35,1.35)}
}
on pointer up(_p,_b){drag=false}
on pointer wheel(d){zoom=clamp(zoom*exp(-d*0.1),0.65,1.25)}
on key "Space" down {running=!running}
on key "Digit1" down {scheme=1}
on key "Digit2" down {scheme=2}
on key "Digit3" down {scheme=3}
on key "KeyH" down {dock=!dock}
on key "KeyR" down {clock=0.0;heading=0.0;tilt=0.0;zoom=1.0;scheme=1}
on tick(dt){if running && !drag {clock+=dt}}

fn spine(t:f32)->vec3{
  return vec3(sin(t)+2.0*sin(2.0*t),cos(t)-2.0*cos(2.0*t),-sin(3.0*t))
}
const STEPS:i32=224
const SIDES:i32=24
mesh Weave{
  for i in 0..STEPS+1{
    let u=f32(i)/f32(STEPS)
    let t=TAU*f32(i%STEPS)/f32(STEPS)
    let tangent=normalize(spine(t+0.001)-spine(t-0.001))
    let a=normalize(cross(tangent,vec3(0.0,0.0,1.0)))
    let b=cross(tangent,a)
    var start=0
    for j in 0..SIDES+1{
      let v=f32(j)/f32(SIDES)
      let angle=TAU*f32(j%SIDES)/f32(SIDES)
      let n=a*cos(angle)+b*sin(angle)
      let k=vert_full(spine(t)+0.42*n,n,vec2(u,v))
      if j==0{start=k}
    }
    if i>0{form.bridge(start-SIDES-1,start,SIDES+1,false,false)}
  }
}
texture Code[256,128] mipmap repeat {
  rect(vec2(0.0),vec2(256.0,128.0),vec4(0.0,0.0,0.0,1.0),0.0)
  for i in 0..8{
    let y=f32(i)*16.0
    rect(vec2(0.0,y+3.0),vec2(256.0,1.0),vec4(0.0,0.65,0.0,1.0),0.0)
    rect(vec2(f32(i*27),y+8.0),vec2(28.0,2.0),vec4(1.0,0.0,0.0,1.0),0.0)
  }
  rect(vec2(0.0,0.0),vec2(3.0,128.0),vec4(0.0,0.0,1.0,1.0),0.0)
}
material Mirror{
  surface(f){return Surface{albedo:vec3(1.0),normal:f.normal,metal:1.0,rough:0.05}}
}
material Cable{
  surface(f){
    let u=f.uv.x
    let v=f.uv.y
    let ink=sample2d(Code,vec2(u*24.0,v+u*2.0)).xyz
    let band=0.5+0.5*cos(6.0*PI*u+0.16*timeNow)
    let base=mix(cold,hot,smoothstep(0.36,0.62,band))
    let paint=mix(base,gold,ink.z)
    let rim=pow(1.0-clamp(abs(dot(f.view,f.normal)),0.0,1.0),3.0)
    let packet=pow(0.5+0.5*cos(12.0*PI*u-2.8*timeNow),24.0)
    let glow=gold*(ink.x*(0.28+packet*2.0)+0.18*ink.z)+base*(0.045+packet*0.12+0.23*rim)
    return Surface{albedo:paint*(1.0-ink.y*0.55),normal:f.normal,metal:0.58,rough:0.34,
      glow:glow,clearcoat:0.32,coat_rough:0.21,anisotropy:0.38,tangent:cross(f.normal,vec3(0.0,0.0,1.0))}
  }
}
material Ground{
  surface(f){
    let p=f.world.xy
    let glow=exp(-0.077*dot(p-vec2(2.1,0.7),p-vec2(2.1,0.7)))
    let fill=mix(vec3(0.005,0.009,0.016),vec3(0.027,0.065,0.085),glow)
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:fill,unlit:true}
  }
}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.0,1.0))
  place s.Panel with Ground at transform(vec3(0.0,0.0,9.0),quat(0.0,1.0,0.0,0.0),vec3(21.0,12.0,1.0))
}
sky(_d){return vec3(0.0)}
on view(_alpha){
  timeNow=clock
  hot=#ec6826;cold=#02899a;gold=#ffdfa7
  if scheme==2{hot=#c94b52;cold=#603bd8;gold=#ffddd0}
  if scheme==3{hot=#adcbdd;cold=#324560;gold=#88eeff}
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(-0.38,0.62,-0.8),color:vec3(1.2,1.25,1.32),ambient:0.0}
  grade{bloom:0.07,vignette:0.16}
  light{at:vec3(4.1,3.4,2.6),color:vec3(32.0,25.0,19.0),size:1.2,radius:10.0}
  light{at:vec3(-1.0,-1.8,4.2),color:vec3(9.0,24.0,32.0),size:0.8,radius:7.0}
  light{at:vec3(4.0,-2.0,6.5),color:vec3(28.0,12.0,6.0),size:0.6,radius:7.0}
  let q=yaw(heading+sin(clock*0.36)*0.53)*axis_angle(vec3(1.0,0.0,0.0),tilt-0.18+0.15*sin(clock*0.56))*axis_angle(vec3(0.0,0.0,1.0),clock*0.073+0.23)
  draw Weave with Cable at transform(vec3(1.65,0.07,5.35),q,vec3(0.91*zoom))
  if dock{
    let size=hud_size()
    let white=vec4(#ecf4f1,1.0)
    let gray=vec4(#c7d4de,0.96)
    let ink=vec4(#f5c897,1.0)
    let x=0.057*size.x
    text(vec2(x,0.088*size.y),15.0,white,LEFT,"U N O R I    /    W O R L D L A N G")
    line(vec2(x,0.375*size.y),vec2(x+37.0,0.375*size.y),2.0,ink)
    text(vec2(x,0.413*size.y),62.0,white,LEFT,"回  环")
    text(vec2(x,0.534*size.y),17.0,ink,LEFT,"F I L A M E N T")
    text(vec2(x,0.635*size.y),15.0,gray,LEFT,"实时镜像     /     10,756 个三角面")
    text(vec2(x,0.904*size.y),15.0,gray,LEFT,"拖动旋转     滚轮缩放     空格暂停     1–3 换色     H 隐藏文字")
  }
}
