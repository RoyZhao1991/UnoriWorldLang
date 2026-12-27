// NIGHTPORT / 潮汐信使 — a courier run through the floating tidal exchange.
use mat from "../shared/surfaces.wl"
use optic from "std/optics"
use field from "std/light"
use kit from "std/parts"
use joint from "std/joint"
use gt from "../atelier/gt.wl"
use stock from "std/stock"
use n from "std/noise"
use p from "std/profile"
use finish from "std/finish"
use form from "std/form"
use space from "std/space"
program "夜港 · 潮汐信使    /    NIGHTPORT" { tick_rate:60hz,frame_ms:16.6,triangles:1500000,lod_px:0.8 }

const TEAL:vec3 = #18fceb
const ICE:vec3 = #48cfff
const PINK:vec3 = #ff1c73
const AMBER:vec3 = #ff9332
const ALLOY:vec3 = #364655
const INK:vec3 = #121927
const STEEL:vec3 = #688394
const SIGNAL:vec3 = #e8ff59
uniform tide:f32=0.0
uniform beacon:i32=0
mesh Street { vert(vec3(-9.0,0.0,14.0));vert(vec3(9.0,0.0,14.0));vert(vec3(9.0,0.0,-78.0));vert(vec3(-9.0,0.0,-78.0));quad(0,1,2,3) }
patch Cable(u,v) { return p.conduit(u,v,vec2(-7.0,0.0),vec2(0.0,-3.9),vec2(7.0,0.42),0.028) }
patch Shade(u,v) {
  let t=abs(v*2.0-1.0)
  return p.lathe(u,v*0.84-0.42,0.31-t*t*(0.048+0.072*t*t))
}
mesh Trim {kit.frame(translate(vec3(0.0,0.0,-0.148)),vec3(0.338,0.389,0.186),0.086,0.057,4)}
patch Crown(u,v) spans(12,1) {
  let r=2.0*cos(v*1.568)*(1.0+0.036*cos(12.0*u*TAU))
  return p.lathe(u,1.67*sin(1.57*v)+0.08*cos(12.0*u*TAU)*(1.0-v),r)
}
patch Filament[3](k,u,v) {
  let w=f32(k)
  let th=v*TAU
  let r=0.012+0.019*v
  let q=vec3(0.24*sin(th+w)+0.15*sin(th*2.0), (v-1.0)*(2.38+0.45*w),0.22*cos(th*1.6))
  return q+p.lathe(u,0.0,r)
}
patch Hoop(u,v) { return p.lathe(u,sin(TAU*v)*0.018,1.0+cos(TAU*v)*0.012) }
// Display shelves sit on two planes behind the front pane.
material Glass {
  surface(f) {
    let q=vec2(f.world.z,f.world.y)
    let eye=vec3(f.view.z,f.view.y,f.view.x)
    let v=finish.recess(q,eye,vec2(1.0),0.36)*vec2(5.9,2.29)
    let k=floor(v)
    let id=n.hash2(i32(k.x),i32(k.y))
    let x=abs(fract(v.x)-0.5)
    let y=fract(v.y)
    let bottle=step(x,0.28-0.166*smoothstep(0.51,0.57,y))*step(y,0.5+0.38*id)
    let shelf=step(0.904,y)
    let behind=finish.recess(q,eye,vec2(1.0),0.93)
    let panel=fract(behind*vec2(0.78,0.52))
    let strip=step(0.976,panel.x)+step(0.977,panel.y)
    let warm=mix(f.tint.xyz,#ffbb69,0.63)
    let edge=1.0-abs(eye.z)
    let edge2=edge*edge
    let reflection=smoothstep(0.22,0.42,abs(eye.x-0.41))*f.tint.xyz
    let light=warm*(0.26+0.46*panel.y+0.53*strip)*(1.0-0.8*bottle-0.9*shelf)
    let accent=bottle*id*(step(x,0.21)*step(abs(y-0.32),0.092)+step(abs(x-0.193),0.019))
    let dust=n.value2(q*vec2(42.0,3.1))
    let line=step(0.843,y)*step(y,0.884)
    let foil=step(0.62,id)*step(x,0.176)*step(abs(y-0.36),0.08)
    let sticker=mix(#bc3522,#d8d7a3,id)*foil
    let led=warm*(line*0.47+0.34*smoothstep(0.62,0.87,y))
    let pane=optic.transmission(vec3(23.0,4.7,11.0),optic.path(0.009,eye.z,1.52))
    let transmission=pane*light*(0.64+0.38*dust)+led*(1.0-bottle)+f.tint.xyz*accent*0.69+sticker*0.48
    let glare=exp(-19.0*abs(eye.x+0.43))*f.tint.xyz+exp(-14.0*abs(eye.x-0.61))*#ffd281
    return Surface{albedo:#112435,glow:transmission+reflection*edge2*0.54+glare*(0.04+0.21*edge)+#124857*(0.27*dust),normal:f.normal,unlit:true}
  }
}
const STOOL_HALF:f32=1.95
fn hasCounter(id:i32)->bool {return id%4==0 || id%4==3 || id==2}
fn seatOffset(id:i32,i:i32)->f32 {return 1.094+0.21*n.hash(id*11+i)}
fn seatDepth(i:i32)->f32 {return (f32(i)/3.0-0.5)*2.0*STOOL_HALF}
material Tile {
  surface(f) {
    let q=f.world.xz
    let uv=q*vec2(1.77,2.61)
    let gap=finish.seam(uv,0.007,0.009+0.002*f.dist)*finish.falloff(f.dist,23.0)
    var stone=mat.mineral(f,q*0.69,0.40)
    let speck=stone.ao
    let fleck=stone.albedo.x*4.6
    let edge=abs(f.world.x)-4.23
    let stud=step(abs(edge),0.077)*step(0.45,fract(q.y*14.0))
    let z=f.local.z*3.25
    let i=i32(clamp(round(1.5*(z/STOOL_HALF+1.0)),0.0,3.0))
    let x=6.2-abs(f.world.x)
    let foot=finish.footprint(vec2(x-seatOffset(i32(f.tint.w),i),z-seatDepth(i)),vec2(0.184))
    let ao=if f.tint.w<0.0 {1.0} else {foot*(0.43+0.57*smoothstep(0.57,1.13,x))}
    let base=mix(#344256,#db8635,stud)*ao*(1.0-0.82*gap)*(0.68+0.35*speck+0.22*fleck)
    stone.albedo=base*vec3(1.25,1.13,0.99)
    stone.rough=clamp(0.28+0.28*gap-0.09*fleck+0.15*(1.0-speck),0.12,0.88)
    stone.metal=0.08+0.68*stud
    stone.ao*=ao
    return stone
  }
}
material Timber {
  surface(f) {
    let q=vec2(f.world.x+f.world.z,f.world.y)
    var grain=mat.wood(f,vec2(q.x*0.60,q.x*0.048-q.y*0.78),f.tint.xyz*1.41)
    let groove=finish.seam(vec2(q.x*9.0,0.5),0.034,0.017+0.003*f.dist)
    let rim=step(0.899,fract(q.y*4.0))
    grain.albedo*=1.0-0.81*groove
    grain.rough+=groove*0.19
    grain.glow=f.tint.xyz*0.09*rim
    return grain
  }
}
material Weathered {
  surface(f) {
    let p=f.world
    let uv=vec2(p.x+p.z,(p.y+p.x)*0.92)
    return mat.patina(f,uv*0.73,f.tint.xyz,0.59)
  }
}
material Paper {
  surface(f) {
    let u=f.uv.x
    let v=f.uv.y
    let fade=finish.falloff(f.dist,30.0)
    let cord=pow(0.5+0.5*cos(v*TAU*16.0),4.0)
    let seam=pow(abs(cos(u*PI*12.0)),18.0)
    var fibers=0.5
    if fade>0.0 { fibers=n.value2(f.uv*vec2(114.0,84.0)) }
    let ribs=0.94-fade*(0.27*cord+0.23*seam+(fibers-0.5)*0.38)
    let hem=step(abs(v-0.5),0.44)
    let script=label_mask("酒|食|港",i32(f.tint.w),vec2(fract(4.0*u),1.0-v)*1.58-vec2(0.29),log2(max(1.0,f.dist*0.28)))
    let weight=0.49+0.51*abs(dot(f.view,f.normal))
    let dye=mix(f.tint.xyz,#ffcd76,sin(PI*v)*0.32)
    let fire=dye*(0.17+1.66*sin(PI*v))*ribs*weight*(1.0-0.94*script)*(0.17+0.83*hem)
    return Surface{albedo:#401816,normal:f.normal,glow:fire,unlit:true}
  }
}
material Sign {
  surface(f) {
    let uv=vec2(f.local.x,-f.local.y)*0.64+vec2(0.5)
    let ink=label_mask("潮|汐|港|夜|電|機|修|理|麺|酒|場|水|母|局|開|店|波|光|海|NIGHTPORT|KAI  /  09|24H|NOODLES|PULSE|DRIFT|07|02|03|01|生|鮮|超|市|SUSHI|MOTEL|薬|浴|湯|金|星|TIDE|南|北|岸|区|雲|LIFT",i32(f.tint.w),uv,log2(max(1.0,f.dist*0.19)))
    let edge=max(abs(f.local.x),abs(f.local.y))
    let rim=smoothstep(0.947,0.956,edge)*(1.0-smoothstep(0.964,0.982,edge))
    let base=finish.panelTint(f.local.xy,vec3(0.012),vec3(0.075),0.042)
    let c=f.tint.xyz*(vec3(ink*(3.82+0.32*cos(f.world.y*124.0)*finish.falloff(f.dist,19.0))+0.92*rim)+base)
    return Surface{albedo:INK,normal:f.normal,unlit:true,glow:c}
  }
}
material District {
  surface(f) {
    let coord=vec2(f.world.x+f.world.z,f.world.y)
    let density=vec2(0.79,0.345)*f.tint.w
    let q=coord*density
    let k=floor(q)
    let id=n.hash2(i32(k.x),i32(k.y))
    let room=n.hash2(i32(floor(q.x*0.25)),i32(k.y))
    let a=fract(q)
    let bars=finish.seam(a,0.05,0.023)
    let lit=step(0.24,a.y)*step(a.y,0.87)*(1.0-bars)
    let v=vec3(f.view.x+f.view.z,f.view.y,dot(f.normal,f.view))
    let inside=fract(finish.recess(q,v,density,0.57/f.tint.w))
    let mullion=step(0.93,inside.x)+step(0.91,inside.y)
    let warm=mix(#ff9851,f.tint.xyz,step(0.39,room))
    let tint=warm*lit*(0.32+0.68*a.y)*(0.66+0.19*mullion)*(0.045+step(0.45,id)*id)
    let sill=step(0.14,a.y)*step(a.y,0.19)
    let trim=step(0.976,fract(q.x*0.2))
    // The glass carries transmitted interior light and a grazing sky tint.
    // Only the metal frame needs direct lamps. Material boundaries stay
    // fixed to the pane, independent of the distance to the viewer.
    let selfLit=tint+f.tint.xyz*(0.096*trim+0.051*sill)
    let steel=#1d2c45*(0.53+0.19*sill+0.34*lit)
    let grazing=1.0-saturate(abs(dot(f.view,f.normal)))
    let reflected=mix(#0d1625,#30436c,grazing*grazing)
    return Surface{albedo:steel,metal:0.49,rough:0.38,normal:f.normal,glow:selfLit+reflected*lit,unlit:lit>0.5}
  }
}
material Asphalt {
  surface(f) {
    let x=abs(f.world.x)
    let z=f.world.z
    let st=f.world.xz
    var ground=mat.mineral(f,st*0.49,0.73)
    let grit=clamp((ground.albedo.x-0.103)*12.0,-0.47,0.47)
    let q=n.value2(st*vec2(1.8,0.98))
    let pool=smoothstep(0.22,0.75,q+grit*0.31)
    let edge=step(abs(x-3.53),0.055)
    let paint=step(abs(x-0.12),0.065)*step(0.16,fract(z/2.4))+edge
    let crossing=step(abs(fract((z+6.3)*0.044)-0.5),0.064)*step(fract(x*1.38),0.6)*step(x,3.2)
    let color=mix(#10151c,#c08324,paint*(0.51+0.42*q+0.33*grit))
    let joints=step(0.988,fract(z*0.39))*step(2.8,x)
    let scuff=smoothstep(0.18,0.61,0.73+grit*0.74-q*0.46)
    let strip=step(abs(x-3.21),0.117)*step(abs(fract(z*1.71-x)-0.5),0.22)
    let lane=mix(color,#b88339,strip*0.55)
    let base=mix(lane,#98a2a6,crossing*(0.62+grit)*scuff)*(1.13+grit*0.63-joints*0.68)
    let origin=if z> -3.35 {vec2(-2.29,2.24)} else {if z> -17.85 {vec2(2.58,-9.0)} else {vec2(-2.51,-26.7)}}
    let under=gt.contact(st-origin)
    let water=finish.waterFilm(st,f.dist,tide,pool)
    ground.albedo=base*under
    ground.ior=mix(1.58,1.333,pool)
    ground.rough=mix(0.39+0.30*(1.0-ground.ao),0.074,pool)
    ground.normal=normalize(water+(ground.normal-f.normal)*(0.64-0.56*pool))
    ground.mirror=(0.28+pool*0.68)*under
    ground.ao=mix(ground.ao,1.0,pool)*under
    return ground
  }
}
material Pulse {
  surface(f) {
    let a=abs(cos(f.uv.x*PI*12.0))
    let wire=pow(a,45.0)
    let rim=pow(1.0-saturate(dot(f.normal,f.view)),2.7)
    let frill=sin(f.uv.x*TAU*12.0)
    let wave=pow(0.5+0.5*sin(f.uv.y*33.0-tide*2.7+frill),3.0)
    let dot_=n.hash2(i32(f.uv.x*160.0),i32(f.uv.y*46.0))
    let bloom=pow(abs(sin(f.uv.y*7.61+0.69*frill+0.31*sin(tide))),13.0)
    let c=mix(#482b9a,#0aa6c2,wave)*0.58+TEAL*(0.7*wire+1.8*rim+step(0.95,dot_)*0.6)+#ff85fa*(bloom*0.9)+#d0ffff*pow(1.0-f.uv.y,28.0)
    return Surface{unlit:true,normal:f.normal,albedo:INK,glow:c*(0.7+0.3*cos(f.world.y*85.0))}
  }
}
material Fiber {
  surface(f) {
    let wave=pow(0.5+0.5*sin(f.world.y*2.4+tide*2.0),6.0)
    return Surface{unlit:true,normal:f.normal,albedo:INK,glow:f.tint.xyz*(0.26+wave*3.2)}
  }
}
material Scanner {
  surface(f) {
    let ready=i32(f.tint.w)==beacon
    let c=if ready { SIGNAL*(1.77+0.59*cos(tide*4.8)) } else { f.tint.xyz*0.21 }
    return Surface{unlit:true,normal:f.normal,albedo:INK,glow:c}
  }
}
sky(d,lighting) {
  if !lighting {
    let cloud=n.fbm2(d.xy*vec2(4.6,11.0),3)
    let halo=exp(-11.0*length(d.xy-vec2(-0.084,0.143)))
    let horizon=mix(#f67b65,#4179a4,smoothstep(0.0,0.237,d.y))
    return mix(horizon,#050f23,smoothstep(0.167,0.82,d.y))*(0.38+0.7*cloud)+#ffd18b*halo*1.26
  }
  let base=mix(#367ea7,#0a1129,saturate(d.y*1.6))+vec3(0.075,0.02,0.057)*max(-d.x,0.0)
  let panel=smoothstep(0.69,0.79,abs(d.x))
  let a=1.0-smoothstep(0.022,0.061,abs(d.y-0.24))
  let b=1.0-smoothstep(0.068,0.088,abs(d.y-0.56))
  let post=1.0-smoothstep(0.028,0.052,abs(abs(d.z)-0.26))
  let hue=mix(#ff2262,#28e5ff,smoothstep(-0.15,0.12,d.z))
  let pavement=1.0-smoothstep(0.05,0.47,abs(d.y+0.325))
  let bounce=1.0-smoothstep(0.013,0.044,abs(d.y+0.315))
  return base+(hue*(a*5.1+b*3.17)+ICE*post*1.77)*panel+mix(#ed6341,#368ad6,0.5+0.5*d.z)*(pavement*2.1+bounce*1.47)
}

part Word(x:vec3,k:i32,w:f32,h:f32,r:quat,c:vec3) {
  place stock.Block with Sign at transform(x,r,vec3(w,h,0.009)) tint vec4(c,f32(k))
}
part Blade(side:f32,w:f32,c:vec3,top:i32,mid:i32,low:i32) {
  let x=vec3(0.0)
  mount stock.Plate(x,vec3(w+0.076,w*3.0+0.09,0.127),INK)
  mount stock.Neon(x+vec3(-side*(w+0.051),0.0,0.0),vec3(0.016,w*3.0,0.126),c)
  for i in 0..3 {
    let q=x+vec3(0.0,w*2.0*f32(1-i),0.15)
    let k=if i==0 { top } else { if i==1 { mid } else { low } }
    mount Word(q,k,w,w,NO_ROTATION,c)
    mount Word(q-vec3(0.0,0.0,0.3),k,w,w,yaw(PI),c)
    mount stock.Plate(q+vec3(side*0.85,0.0,-0.17),vec3(0.86,0.05,0.07),STEEL)
  }
}
fn shopLight(id:i32)->vec3 {
  if id==2 { return #ff8b38 }
  if id==3 { return #43f6ff }
  if id==5 { return #9964ff }
  if id==4 { return #ff3254 }
  return if id%4==0 { AMBER } else { if id%4==1 { PINK } else { if id%4==2 { ICE } else { TEAL } } }
}
part Lantern(c:vec3,stamp:i32) {
  place Shade with Paper tint vec4(c,f32(stamp))
  place Flange with stock.Brushed at Transform{pos:UP*0.36,rot:axis_angle(vec3(1.0,0.0,0.0),-90deg)} tint vec4(INK,1.0)
  mount stock.Post(vec3(0.0,-0.42,0.0),0.048,0.143,INK)
  mount stock.Post(vec3(0.0,-0.56,0.0),0.091,0.018,AMBER)
}
// Turn a profile around Y. The same generatrix works for seat, plinth
// and vessel. Rings retain their sharp creases at mechanical joins.
const UP:vec3=vec3(0.0,1.0,0.0)
const BAR:f32=1.094
const PEDESTAL_PROFILE:[vec2;11]=[vec2(0.0,0.177),vec2(0.018,0.186),vec2(0.033,0.171),vec2(0.05,0.088),vec2(0.086,0.056),vec2(0.11,0.042),vec2(0.48,0.037),vec2(0.52,0.052),vec2(0.571,0.175),vec2(0.59,0.214),vec2(0.612,0.214)]
mesh Pedestal {
  let steps=form.circleSteps(0.214,0.00095)
  crease(32deg)
  var prev=-1
  for i in 0..11 { prev=form.turn(prev,PEDESTAL_PROFILE[i],steps) }
  for i in 0..3 {
    let a=TAU*f32(i)/3.0
    form.rod(UP*0.157,vec3(0.159*sin(a),0.192,0.159*cos(a)),0.009,0.01,5)
  }
  prev=form.turn(-1,vec2(0.177,0.154),steps)
  prev=form.turn(prev,vec2(0.19,0.166),steps)
  prev=form.turn(prev,vec2(0.201,0.154),steps)
  prev=form.turn(prev,vec2(0.191,0.142),steps)
  prev=form.turn(prev,vec2(0.177,0.154),steps)
}
const CUSHION_PROFILE:[vec2;7]=[vec2(0.611,0.212),vec2(0.626,0.232),vec2(0.67,0.232),vec2(0.692,0.22),vec2(0.698,0.198),vec2(0.69,0.188),vec2(0.68,0.106)]
mesh Cushion {
  let steps=form.circleSteps(0.232,0.0008)
  var prev=-1
  for i in 0..7 { prev=form.turn(prev,CUSHION_PROFILE[i],steps) }
  form.cap(prev,steps,false)
}
const FLACON_PROFILE:[vec2;8]=[vec2(0.0,0.063),vec2(0.016,0.073),vec2(0.201,0.073),vec2(0.237,0.053),vec2(0.261,0.028),vec2(0.337,0.024),vec2(0.34,0.031),vec2(0.361,0.031)]
mesh Flacon {
  let steps=form.circleSteps(0.073,0.00055)
  var prev=-1
  for i in 0..8 { prev=form.turn(prev,FLACON_PROFILE[i],steps) }
  form.cap(prev,steps,false)
}
mesh Worktop { form.bezel(translate(vec3(0.0)),vec3(0.51,0.054,2.52),0.039,0.013,7) }
part Bottle(c:vec3) {
  place Flacon with stock.Brushed tint vec4(#152b30,1.0)
  mount stock.Post(UP*0.125,0.054,0.074,c)
}
part Stool(seat:vec3) {
  place Pedestal with stock.Brushed tint vec4(STEEL,1.0)
  place Cushion with stock.Brushed tint vec4(seat,1.0)
}
part Counter(side:f32,c:vec3,id:i32) {
  place Worktop with Weathered at translate(vec3(-side*0.24,BAR-0.054,0.0)) tint vec4(STEEL,1.0)
  for i in 0..3 {
    let foot=vec3(-side*0.42,0.162,f32(i)*2.34-2.34)
    mount stock.Post(foot+UP*0.412,0.412,0.053,INK)
  }
  mount stock.Neon(vec3(-side*0.734,0.997,0.0),vec3(0.018,0.012,2.47),c*0.85)
  for i in 0..4 {
    let a=vec3(-side*seatOffset(id,i),0.162,joint.slot(i,4,2.0*STOOL_HALF+0.464,0.464,0.2))
    mount Stool(if id%2==0 {#922d23} else {#14353c}) at translate(a)
  }
  place stock.Block with Timber at Transform{pos:vec3(-side*0.274,0.613,0.0),scale:vec3(0.31,0.449,2.473)} tint vec4(#80432c,1.0)
  mount stock.Strut(vec3(-side*0.654,0.372,-2.41),vec3(-side*0.654,0.372,2.41),0.026,#cf9846)
  for i in 0..3 {
    let tray=vec3(-side*0.515,BAR,f32(i)*1.56-0.75)
    if (i+id)%3!=0 { place Serving with stock.Brushed at translate(tray) tint vec4(#ffebc9,1.0) }
  }
  for i in 0..9 {
    let offset=f32(i/3)*1.56-1.73+f32(i%3)*0.19
    let q=vec3(-side*(0.26+0.177*n.hash(id+i)),BAR,offset)
    mount Bottle(if i%3==0 {AMBER} else {c}) at Transform{pos:q,scale:vec3(0.72+0.34*n.hash(i*3))}
  }
}
// All furnishings use local +Z as the street-facing side.
const HOOD_HALF:f32=3.115
const HOOD_RISE:f32=0.213
const PIN:f32=0.366
const BORE:f32=0.368
mesh Socket { form.band(0.0,0.217,0.061,0.217-BORE*0.5,16) }
mesh Hood {
  kit.bow(translate(vec3(0.0)),HOOD_HALF,HOOD_RISE,vec2(0.07,0.716),20)
}
mesh Valance {
  kit.bow(translate(vec3(0.0)),HOOD_HALF,HOOD_RISE,vec2(0.018,0.035),20)
}
mesh HoodRib {
  kit.pipe(vec3(0.0,-0.58,0.0),vec3(0.0,-0.12,0.0),vec3(0.0,-0.21,1.1),vec3(0.0,-0.045,1.22),vec3(1.0,0.0,0.0),0.033,18,12)
}
mesh Flange {
  kit.hub(translate(vec3(0.0)),PIN*0.5,0.16,0.022,16)
}
mesh Board {
  form.bezel(translate(vec3(0.0)),vec3(2.26,0.459,0.093),0.148,0.032,4)
}
mesh Housing {
  kit.frame(translate(vec3(0.0)),vec3(1.103,0.575,0.145),0.14,0.092,3)
}
mesh Lever {
  kit.pipe(vec3(0.0,-0.29,0.0),vec3(0.0,-0.29,0.213),vec3(0.0,0.29,0.213),vec3(0.0,0.29,0.0),vec3(1.0,0.0,0.0),0.019,18,12)
}
mesh Serving {
  let steps=form.circleSteps(0.123,0.0006)
  var a=form.turn(-1,vec2(0.0,0.054),steps)
  a=form.turn(a,vec2(0.017,0.056),steps)
  a=form.turn(a,vec2(0.055,0.108),steps)
  a=form.turn(a,vec2(0.106,0.123),steps)
  a=form.turn(a,vec2(0.113,0.118),steps)
  a=form.turn(a,vec2(0.09,0.105),steps)
  form.cap(a,steps,false)
  for i in 0..2 {
    let x=f32(i)*0.021
    form.rod(vec3(x-0.077,0.093,-0.015),vec3(x+0.165,0.184,0.039),0.003,0.005,5)
  }
}
patch Cloth(u,v) {
  let x=u-0.5
  let wave=0.039*sin(u*TAU*2.0+v*1.27)+0.016*cos(u*TAU*3.0)
  return vec3(x*0.565+0.043*v*v,1.14*v-0.55+0.022*cos(u*PI),wave*(1.0-0.78*v))
}
material ClothInk {
  surface(f) {
    let uv=f.uv
    let seal=label_mask("潮|風|亭|鮮|魚|屋",i32(f.tint.w),vec2(uv.x,1.0-uv.y)*vec2(1.07,2.1)-vec2(0.035,0.43),log2(max(1.0,f.dist*0.24)))
    let hem=step(abs(uv.y-0.092),0.026)+step(abs(uv.y-0.168),0.009)
    let dye=mix(f.tint.xyz,#fff2c6,saturate(seal+hem))
    return Surface{albedo:dye,glow:dye*0.116,rough:0.89,normal:f.normal}
  }
}
part Awnings(ink:vec3,index:i32) {
  place Hood with stock.Brushed tint vec4(ALLOY,1.0)
  place Valance with stock.Lamp at translate(vec3(0.0,-0.053,0.721)) tint vec4(ink*2.1,1.0)
  for i in 0..2 {
    let t=vec3(f32(i*2-1)*2.792,0.0,-0.531)
    place HoodRib with stock.Brushed at translate(t) tint vec4(#b98f56,1.0)
    place Flange with stock.Brushed at translate(t-UP*0.571) tint vec4(ALLOY,1.0)
  }
  place Board with stock.Brushed at translate(vec3(0.0,0.94,-0.421)) tint vec4(#795441,1.0)
  if index%3==1 || index%4==0 {
    let side=if index%2==1 { 1.0 } else { -1.0 }
    for i in 0..3 {
      let a=joint.slot(i,3,1.793,0.565,0.03)
      let dye=if index%3==1 { #123055 } else { #ac2526 }
      let x=1.676*side+a
      let anchor=vec3(x,kit.bowHeight(x,HOOD_HALF,HOOD_RISE)-0.061,0.636)
      mount stock.Strut(anchor-UP*0.22,anchor+UP*0.032,0.016,ALLOY)
      let mark=if index%3==1 { i } else { i+3 }
      place Cloth with ClothInk at translate(anchor-UP*0.772) tint vec4(dye,f32(mark))
    }
  }
}
part Blind(ink:vec3,index:i32) {
  place stock.Block with Timber at Transform{scale:vec3(1.213,1.08,0.083)} tint vec4(#62382b,1.0)
  for i in 0..6 {
    let t=vec3(joint.slot(i,6,2.41,0.038,0.24),0.0,0.087)
    mount stock.Plate(t,vec3(0.019,1.09,0.033),ALLOY)
  }
  place Lever with stock.Brushed at translate(vec3(0.625,-0.24,0.085)) tint vec4(#e2ab6e,1.0)
  mount Word(vec3(0.0,0.44,0.123),if index%2==1 { 27 } else { 28 },0.39,0.27,NO_ROTATION,ink)
}
part Chiller() {
  place Housing with stock.Brushed tint vec4(ALLOY,1.0)
  mount stock.Plate(vec3(0.0,0.0,-0.18),vec3(1.04,0.524,0.051),INK)
  for i in 0..2 {
    let t=vec3(f32(i*2-1)*0.503,0.0,0.01)
    place Flange with stock.Brushed at translate(t-vec3(0.0,0.0,0.14)) tint vec4(STEEL,1.0)
    for k in 0..6 {
      let angle=f32(k)*TAU/6.0
      let c=t+vec3(sin(angle)*0.289,cos(angle)*0.289,-0.042)
      place stock.Block with stock.Brushed at transform(c,axis_angle(vec3(0.0,0.0,1.0),0.35-angle),vec3(0.061,0.164,0.017)) tint vec4(ALLOY,1.0)
    }
  }
  for i in 0..6 {
    let y=joint.slot(i,6,0.93,0.032,0.1)
    mount stock.Plate(vec3(0.0,y,0.124),vec3(1.027,0.016,0.03),STEEL)
  }
}
part Shop(side:f32,j:i32) {
  let id=j*2+i32(side*0.5+0.5)
  let color=shopLight(id)
  let wall=vec3(6.2*side,0.0,0.0)
  let face=yaw(-side*PI*0.5)
  let door=wall+vec3(0.0,1.42,0.0)
  mount stock.Plate(door+vec3(0.6*side,1.0,0.0),vec3(0.45,2.44,3.25),ALLOY)
  place stock.Block with Glass at transform(door+vec3(0.12*side,0.0,0.0),NO_ROTATION,vec3(0.05,1.04,2.87)) tint vec4(color,1.0)
  for i in 0..10 {
    let u=f32(i)*0.61-2.75
    mount stock.Plate(door+vec3(0.0,0.0,u),vec3(0.12,1.25,0.026),INK)
    if i%3==0 {
      mount stock.Neon(door+vec3(-side*0.026,0.66,u+0.28),vec3(0.034,0.036,0.22),color*2.4)
    }
  }
  for i in 0..3 { mount stock.Plate(door+vec3(0.0,f32(i)*1.05-1.05,0.0),vec3(0.14,0.06,3.2),INK) }
  let canopy=wall+vec3(-side*0.52,2.98,0.0)
  mount Awnings(color,id) at Transform{pos:canopy,rot:face}
  let k=if id%4==0 {22} else {if id%4==1 {24} else {if id%4==2 {20} else {23}}}
  mount Word(wall+vec3(-side*0.216,3.92,0.0),if id>4 {if id%3==0 {33+id%2} else {k}} else {k},2.11,0.379,face,color)
  if hasCounter(id) {
    let count=if id%3==1 || id%4==0 { 3 } else { 5 }
    for i in 0..count {
      let x=joint.slot(i,count,if count==3 {3.15} else {5.34},0.62,0.18)
      let offset=if count==3 { x-1.092 } else { x }
      let y=kit.bowHeight(offset,HOOD_HALF,HOOD_RISE)
      let socket=canopy+vec3(-side*0.41,y-0.07,offset)
      let c=if id%4==3 { #fa1743 } else { #ff6719 }
      place Socket with stock.Brushed at Transform{pos:socket,rot:axis_angle(vec3(1.0,0.0,0.0),-90deg)} tint vec4(STEEL,1.0)
      mount Lantern(c,if i%2==1 { 2 } else { if count==3 { 1 } else { 0 } }) at joint.fit(translate(socket),BORE,translate(UP*0.52),PIN,vec2(0.001,0.004))
    }
    mount Counter(side,color,id) at translate(wall)
  } else {
    mount Blind(color,id) at Transform{pos:door+vec3(-side*0.153,0.0,-1.31),rot:face}
    mount Word(door+vec3(-side*0.25,0.21,1.02),21,0.71,0.28,face,color)
  }
  let h=7.9+10.7*n.hash(id+31)
  let tower=wall+vec3(side*2.89,4.8+h,0.0)
  place stock.Block with District at transform(tower,NO_ROTATION,vec3(2.77,h,3.248)) tint vec4(mix(color,ICE,0.56),1.0)
  for i in 0..6 {
    let q=wall+vec3(-side*0.23,4.87+f32(i)*3.94,0.0)
    if q.y>h*2.0+4.86 { continue }
    mount stock.Plate(q,vec3(0.51,0.106,3.23),INK)
    if (i+id)%3==0 { mount stock.Neon(q-vec3(side*0.502,0.02,0.0),vec3(0.013,0.014,2.84),color*2.0) }
  }
  for i in 0..2 {
    let q=wall+vec3(-side*0.37,9.21,3.02-f32(i)*0.199)
    mount stock.Post(q,9.12,0.091,STEEL)
    for b in 0..6 { mount stock.Post(q+vec3(0.0,3.1*f32(b)-7.77,0.0),0.056,0.12,INK) }
  }
  let vent=wall+vec3(-side*0.27,5.81,-1.38)
  if id%3!=0 { mount Chiller() at Transform{pos:vent-vec3(side*0.33,0.0,0.0),rot:face} }
  let at_=wall+vec3(-side*(1.33+n.hash(id)*0.79),5.12+2.13*n.hash(id),1.17)
  if id==2 { mount Blade(side,0.64,#ff3116,3,9,10) at translate(at_+vec3(0.0,-0.33,0.0)) }
  if id==3 { mount Blade(side,0.62,#00fcff,0,1,2) at translate(at_) }
  if id==4 { mount Blade(side,0.43,#ffc969,18,30,32) at translate(at_) }
  if id==5 { mount Blade(side,0.72,#ff1385,4,36,37) at translate(at_) }
  if id==6 { mount Blade(side,0.65,TEAL,5,6,7) at translate(at_) }
  if id==7 { mount Blade(side,0.46,AMBER,38,39,13) at translate(at_) }
  if id>8 && id%3!=0 { mount Blade(side,0.51,color,if side>0.0 {41} else {42},43,44) at translate(at_) }
  let step_=vec3(4.08*side,0.08,0.0)
  place stock.Block with Tile at transform(step_+vec3(1.31*side,0.0,0.0),NO_ROTATION,vec3(1.438,0.081,3.25)) tint vec4(1.0,1.0,1.0,if hasCounter(id) {f32(id)} else {-1.0})
  for i in 0..11 {
    let q=step_+vec3(-0.14*side,0.012,f32(i)*0.59-2.96)
    mount stock.Plate(q,vec3(0.08,0.092,0.284),STEEL)
    if i%3==1 { mount stock.Neon(q-vec3(side*0.09,0.0,0.0),vec3(0.016,0.024,0.135),color*1.75) }
  }
}
fn terminal(i:i32)->vec3 {
  return if i==0 { vec3(3.37,0.0,-0.68) } else { if i==1 { vec3(-3.37,0.0,-13.2) } else { vec3(2.91,0.0,-30.0) } }
}
fn frontage(i:i32)->vec3 { return vec3(0.0,0.0,5.0-f32(i/2)*6.5) }
part Market() {
  place Street with Asphalt
  for i in 0..16 { mount Shop(f32((i%2)*2-1),i/2) at translate(frontage(i)) }
}
material Eclipse blend {
  surface(f) {
    let p_=f.world.xy-vec2(-0.22,6.53)
    let r=length(p_)
    let y=saturate(p_.y*0.095+0.5)
    let stripe=smoothstep(0.0,0.108,fract(p_.y*2.18)-0.29+0.47*y)
    let haze=exp(-r*0.133)
    let disk=(1.0-smoothstep(5.02,5.08,r))*stripe
    let bank=n.fbm2(p_*vec2(0.082,0.52)+vec2(12.8,4.1),3)
    let cloud=smoothstep(0.41,0.73,bank)
    let glow=mix(#fe215c,#ffd785,y)*(disk*2.1*(1.0-0.48*cloud)+(0.29+0.68*cloud)*haze)+#503765*cloud
    let fade=1.0-smoothstep(0.42,0.98,max(abs(f.local.x),abs(f.local.y)))
    return Surface{normal:f.normal,albedo:INK,glow:glow,opacity:fade,unlit:true}
  }
}
part Skyline() {
  for i in 0..33 {
    let side=f32(i%2*2-1)
    let h=6.1+n.hash(i+7)*12.4
    let x=vec3(side*(8.1+n.hash(i)*29.0),h-4.0,-59.0-n.hash(i+67)*31.0)
    place stock.Block with District at transform(x,NO_ROTATION,vec3(2.66,h,3.4)) tint vec4(ICE,1.0)
    mount stock.Neon(x+vec3(-2.68,0.0,3.41),vec3(0.042,h,0.047),if i%3==0 {PINK} else {TEAL})
    mount stock.Post(x+UP*(h+0.82),1.7,0.061,INK)
    mount stock.Neon(x+UP*(h+2.55),vec3(0.094),PINK*3.0)
  }
  for i in 0..12 {
    let x=vec3(f32(i%2*2-1)*(6.04+n.hash(i+77)*20.0),0.0,-65.74-n.hash(i+82)*18.0)
    let h=2.1+3.91*n.hash(31+i)
    place stock.Block with District at transform(x+UP*h*0.5,NO_ROTATION,vec3(1.56,h*0.5,1.26)) tint vec4(AMBER,2.1)
    mount stock.Neon(x+UP*h,vec3(1.61,0.048,1.32),AMBER*1.29)
  }
  mount Crane(9.71,-60.5,-1.0)
  mount Crane(-10.5,-54.8,1.0)
  // Across the water. Local coordinates keep the luminous rim round.
  place stock.Block with Eclipse at Transform{pos:vec3(-0.22,5.65,-81.8),scale:vec3(28.0,18.0,0.016)}
  for k in 0..23 {
    let x=f32(k-11)*1.204
    let h=1.15+3.0*n.hash(34+k)
    let q=vec3(x,0.5*h,-56.16)
    place stock.Block with District at Transform{pos:q,scale:vec3(0.535,h*0.5,0.596)} tint vec4(mix(ICE,AMBER,n.hash(k)),4.8)
    mount stock.Neon(vec3(x,h,-55.52),vec3(0.33,0.018,0.026),if k%3==0 { TEAL*1.5 } else { PINK*1.6 })
    mount stock.Neon(vec3(x,0.133,-51.8),vec3(0.42,0.032,0.046),AMBER*2.05)
  }
}
part Overhead() {
  for i in 0..4 {
    let z=4.0-f32(i)*12.6
    for j in 0..6 {
      place Cable with stock.Brushed at transform(vec3(0.0,7.69+f32(j)*0.21,z-0.21*f32(j)),yaw(f32(j)*0.066),vec3(1.0,0.84+1.1*n.hash(j),1.0)) tint vec4(INK,1.0)
    }
  }
  mount Dock()
  for i in 0..2 {
    let side=f32(2*i-1)
    for k in 0..6 {
      let q=vec3(side*5.06,8.5,-f32(k)*7.53)
      mount stock.Post(q,3.1,0.126,ALLOY)
      mount stock.Neon(q+vec3(-side*0.129,1.03,0.0),vec3(0.04,1.82,0.046),if k%3==2 {PINK} else {ICE})
      mount stock.Strut(q+vec3(0.0,2.0,0.0),q+vec3(side*1.13,3.62,0.0),0.11,ALLOY)
    }
  }
}
mesh Span { kit.bow(translate(vec3(0.0)),SPAN_HALF,0.98,vec2(0.158,0.13),36) }
mesh Edge { kit.bow(translate(vec3(0.0)),SPAN_HALF,0.98,vec2(0.022,0.042),36) }
mesh Parapet {
  kit.frame(translate(vec3(0.0)),vec3(2.536,0.618,0.129),0.231,0.092,10)
}
mesh CrossBrace {
  for i in 0..11 {
    let x=joint.slot(i,11,11.92,0.07,0.46)
    let y=kit.bowHeight(x,SPAN_HALF,0.98)
    form.rod(vec3(x,-1.33+y,0.0),vec3(x,-0.21,0.0),0.036,0.054,6)
  }
  for i in 0..10 {
    let x=f32(i)*1.216-6.08
    form.rod(vec3(x,0.08,0.0),vec3(x+0.608,1.05,0.0),0.049,0.079,6)
    form.rod(vec3(x+0.608,1.05,0.0),vec3(x+1.216,0.08,0.0),0.079,0.049,6)
  }
}
const SPAN_HALF:f32=6.37
const SUPPORT_HALF:f32=6.37
part Footbridge() {
  mount stock.Plate(vec3(0.0),vec3(SUPPORT_HALF,0.192,1.56),ALLOY)
  for i in 0..2 {
    let support=translate(vec3(0.0,-1.33,f32(i*2-1)*1.426))
    let offset=vec3(SPAN_HALF,0.0,0.0)
    let anchor=vec3(SUPPORT_HALF,0.0,0.0)
    let placement=space.mate(support*translate(-anchor),translate(-offset))
    joint.check(placement*translate(offset),support*translate(anchor),0.0001,0.0001)
    place Span with stock.Brushed at placement tint vec4(STEEL,1.0)
    place Edge with stock.Lamp at placement*translate(vec3(0.0,0.0,0.138)) tint vec4(AMBER*1.8,1.0)
    place CrossBrace with stock.Brushed at translate(vec3(0.0,0.0,support.pos.z)) tint vec4(#97502e,1.0)
    mount stock.Plate(vec3(0.0,1.13,support.pos.z),vec3(6.38,0.049,0.098),INK)
    mount stock.Neon(vec3(0.0,0.052,support.pos.z+0.18),vec3(6.37,0.018,0.023),PINK*2.0)
    for k in 0..7 {
      let x=joint.slot(k,7,10.84,0.27,0.8)
      place Flange with stock.Brushed at translate(vec3(x,-0.034,support.pos.z+0.06)) tint vec4(ALLOY,1.0)
    }
  }
  for i in 0..10 {
    let x=joint.slot(i,10,10.88,0.23,0.82)
    mount stock.Plate(vec3(x,-0.231,0.0),vec3(0.079,0.076,1.42),INK)
    mount stock.Neon(vec3(x,-0.313,0.0),vec3(0.028,0.011,1.167),if i%3==0 { AMBER } else { PINK*0.33 })
  }
  place Parapet with stock.Brushed at translate(vec3(0.0,0.636,1.666)) tint vec4(#cb9055,1.0)
  mount Word(vec3(0.0,0.636,1.718),19,2.461,0.542,NO_ROTATION,AMBER)
}
mesh Arch[2](i) {
  let r=if i==0 { 0.169 } else { 0.052 }
  // Local XY. Only the visible half of the tunnel has material.
  let a=vec3(-4.68,0.0,0.0)
  let b=vec3(-4.68,5.68,0.0)
  let c=vec3(-2.4,5.79,0.0)
  let d=vec3(0.0,5.79,0.0)
  kit.pipe(a,b,c,d,vec3(0.0,0.0,1.0),r,19,8)
  kit.pipe(d,vec3(-c.x,c.y,0.0),vec3(-b.x,b.y,0.0),-a,vec3(0.0,0.0,1.0),r,19,8)
}
mesh Tie {
  kit.frame(translate(vec3(0.0)),vec3(1.54,0.191,0.072),0.131,0.056,3)
}
part Dock() {
  for i in 0..6 {
    let q=vec3(0.0,0.16,-40.7-f32(i)*1.51)
    place Arch[0] with stock.Brushed at translate(q) tint vec4(#788798,1.0)
    place Arch[1] with stock.Lamp at translate(q+vec3(0.0,0.0,0.166)) tint vec4(if i%3==0 {AMBER*2.1} else {ICE*1.57},1.0)
    for j in 0..2 {
      let side=f32(2*j-1)
      let foot=q+vec3(4.68*side,0.36,0.0)
      mount stock.Plate(foot,vec3(0.306,0.36,0.312),ALLOY)
      mount stock.Neon(foot+vec3(0.0,0.138,0.321),vec3(0.25,0.039,0.015),AMBER*1.69)
    }
  }
  for i in 0..2 {
    let x=f32(i*2-1)
    mount stock.Plate(vec3(4.86*x,0.462,-46.34),vec3(0.14,0.326,5.765),INK)
    mount stock.Neon(vec3(4.7*x,0.65,-46.34),vec3(0.033,0.046,5.765),ICE)
    mount stock.Plate(vec3(x*1.513,5.82,-44.49),vec3(0.18,0.139,4.187),ALLOY)
  }
  place Tie with stock.Brushed at translate(vec3(0.0,5.588,-40.409)) tint vec4(AMBER,1.0)
  mount Word(vec3(0.0,5.586,-40.343),20,1.5,0.143,NO_ROTATION,AMBER)
}
// A distant loading gantry using the same rod and coupler as the street.
part Crane(x:f32,z:f32,angle:f32) {
  let base=vec3(x,0.0,z)
  let head=base+UP*7.0
  let boom=vec3(angle*7.14,1.36,0.0)
  for i in 0..2 {
    let foot=base+vec3(f32(i*2-1)*1.21,0.0,0.0)
    mount stock.Strut(foot,head,0.36,ALLOY)
    mount stock.Strut(head+UP*f32(i),head+boom+UP*f32(i),0.153,STEEL)
  }
  mount stock.Post(head+UP*1.65,2.68,0.179,INK)
  for k in 0..6 {
    let a=f32(k)/6.0
    let d=boom/12.0
    mount stock.Strut(head+boom*a,head+boom*a+UP+d,0.051,STEEL)
    mount stock.Strut(head+boom*a+UP+d,head+boom*a+d*2.0,0.051,STEEL)
  }
  mount stock.Strut(head+boom,head+UP*4.3,0.064,STEEL)
  mount stock.Neon(head+UP*4.5,vec3(0.134),PINK*4.4)
  mount stock.Plate(head,vec3(1.6,0.787,1.0),INK)
  mount stock.Neon(head+vec3(0.0,0.2,1.009),vec3(1.44,0.17,0.031),AMBER)
  mount stock.Strut(head+boom,head+boom-UP*6.32,0.044,INK)
  mount stock.Plate(head+boom-UP*6.42,vec3(1.44,0.51,0.87),ALLOY)
}

part Medusa() {
  let jelly=vec3(0.0)
  place Crown with Pulse at translate(jelly)
  for i in 0..33 {
    let a=f32(i)*TAU/33.0
    let pos=jelly+vec3(1.74*sin(a),0.031,1.74*cos(a))
    place Filament[i%3] with Fiber at transform(pos,yaw(a),vec3(0.97,0.62+0.46*n.hash(i),1.0)) tint vec4(if i%5==0 {PINK} else {TEAL},1.0)
  }
  for i in 0..3 {
    place Hoop with Fiber at transform(jelly+vec3(0.0,0.08-f32(i)*0.057,0.0),NO_ROTATION,vec3(1.995+0.028*f32(i))) tint vec4(ICE,1.0)
  }
}
part Kiosk(i:i32) {
    let pos=vec3(0.0)
    for k in 0..2 {
      let side=f32(2*k-1)
      place Lever with stock.Brushed at Transform{pos:vec3(side*0.32,1.23,0.0),rot:yaw(side*90deg),scale:vec3(0.76)} tint vec4(AMBER,1.0)
      mount stock.Neon(vec3(side*0.215,0.97,0.218),vec3(0.043,0.011,0.02),TEAL)
    }
    place Flange with stock.Brushed at transform(vec3(0.0),axis_angle(vec3(1.0,0.0,0.0),-90deg),vec3(1.98,1.98,0.8)) tint vec4(ALLOY,1.0)
    for k in 0..4 {
      mount stock.Post(UP*(0.235+0.16*f32(k)),0.024,0.196,STEEL)
    }
    mount Word(vec3(0.0,1.506,0.206),24,0.173,0.04,NO_ROTATION,TEAL)
    place Trim with stock.Brushed at translate(pos+vec3(0.0,1.23,0.18)) tint vec4(STEEL,1.0)
    mount stock.Post(pos+vec3(0.0,0.61,0.0),0.61,0.164,INK)
    mount stock.Plate(pos+vec3(0.0,1.23,0.0),vec3(0.287,0.363,0.186),STEEL)
    mount Word(pos+vec3(0.0,1.24,0.19),if i==0 {28} else {25+i},0.274,0.18,NO_ROTATION,ICE)
    place stock.Block with Scanner at transform(pos+vec3(0.0,1.65,0.0),NO_ROTATION,vec3(0.31,0.046,0.179)) tint vec4(TEAL,f32(i))
    place Hoop with Scanner at transform(pos+vec3(0.0,0.017,0.0),NO_ROTATION,vec3(0.59,1.2,0.59)) tint vec4(TEAL,f32(i))
}
world {
  field.volume(vec3(-8.0,-1.0,-45.0),vec3(8.0,8.0,11.0),0.375)
  for i in 0..16 {
    let side=f32(2*(i%2)-1)
    let z=frontage(i).z
    field.source(vec3(5.94*side,1.76,z),vec3(0.08,0.74,2.7),mix(shopLight(i),#ffa056,0.64)*1.67)
    field.wall(vec3(5.58*side,0.38,z),vec3(0.37,0.5,2.46))
    field.source(vec3(4.71*side,2.64,z),vec3(0.21,0.04,2.5),shopLight(i)*1.98)
    field.source(vec3(4.67*side,0.23,z),vec3(0.1,0.1,2.39),shopLight(i)*0.61)
    field.wall(vec3(5.89*side,2.21,z-3.15),vec3(0.72,2.31,0.096))
  }
  for i in 1..8 {
    let side=f32(i%2*2-1)
    field.source(vec3(side*3.65,5.43,6.07-f32(i)*4.32),vec3(0.24,1.19,0.27),(if i%2==1 {PINK} else {ICE})*2.77)
  }
  field.source(vec3(0.0,4.4,-19.0),vec3(5.63,0.08,0.68),PINK*1.6)
  mount Market()
  // Exposed pavement, the two shop fronts and the underside of the footbridge.
  field.reflector(vec3(0.0,0.19,-3.3),UP,2.6,#7999b8)
  for i in 0..2 {
    let side=f32(2*i-1)
    field.reflector(vec3(5.03*side,1.59,-1.5),vec3(-side,0.0,0.0),1.36,#fdc19b)
  }
  field.reflector(vec3(0.0,5.0,-18.4),-UP,1.94,#eb7360)
  mount Skyline()
  mount Overhead()
  mount Footbridge() at translate(vec3(0.0,4.82,-19.0))
  mount Medusa() at translate(vec3(-0.22,5.5,-4.3))
  for i in 0..3 { mount Kiosk(i) at translate(terminal(i)) }
  mount gt.Coupe(#ed3926,0.0) at translate(vec3(-2.29,0.0,2.24))
  mount gt.Coupe(#447aaf,0.0) at translate(vec3(2.58,0.0,-9.0))
  mount gt.Coupe(AMBER,0.0) at translate(vec3(-2.51,0.0,-26.7))
}
state here:vec3=vec3(0.19,0.0,9.88)
state heading:f32=0.0
state pitch:f32=0.096
state stage:i32=0
state elapsed:f32=0.0
state started:bool=false
state drag:bool=false
state hud:bool=true
state gizmo:bool=false
fn deliver() {
  if stage<3 && distance(here,terminal(stage))<2.15 { stage+=1 }
}
fn clear(q:vec3)->bool {
  if abs(q.x)>3.64 || q.z>10.2 || q.z< -39.0 { return false }
  if q.x< -1.09 && (abs(q.z-2.24)<2.4 || abs(q.z+26.7)<2.4) { return false }
  if q.x>1.2 && abs(q.z+9.0)<2.4 { return false }
  for i in 0..3 { if distance(q,terminal(i))<0.48 { return false } }
  return true
}
on pointer down(_p,_b) { drag=true }
on pointer move(_p,d) { if drag { heading+=d.x*2.49; pitch=clamp(pitch-d.y*1.9,-1.39,1.39) } }
on pointer up(_p,_b) { drag=false }
on key "KeyR" down { restart() }
on key "KeyH" down { hud=!hud }
on key "KeyG" down { gizmo=!gizmo }
on key "KeyE" down { deliver() }
on tick(dt) {
  var move=vec3(0.0)
  if key("KeyW") || key("ArrowUp") { move+=vec3(0.0,0.0,-1.0) }
  if key("KeyS") || key("ArrowDown") { move+=vec3(0.0,0.0,1.0) }
  if key("KeyA") { move+=vec3(-1.0,0.0,0.0) }
  if key("KeyD") { move+=vec3(1.0,0.0,0.0) }
  if key("ArrowLeft") { heading-=dt*1.64 }
  if key("ArrowRight") { heading+=dt*1.64 }
  if length(move)>0.0 {
    started=true
    let delta=yaw(-heading)*normalize(move)*(dt*(if key("ShiftLeft") || key("ShiftRight") {6.8} else {3.48}))
    let a=here+vec3(delta.x,0.0,0.0)
    if clear(a) { here=a }
    let b=here+vec3(0.0,0.0,delta.z)
    if clear(b) { here=b }
  }
  if stage<3 && started { elapsed+=dt }
}
on view(a) {
  tide=now()+a/60.0
  beacon=stage
  let eye=here+vec3(0.0,1.59,0.0)
  let front=vec3(sin(heading)*cos(pitch),sin(pitch),-cos(heading)*cos(pitch))
  camera {eye:eye,look:eye+front,fov:54deg,near:0.075,range:112.0}
  sun {dir:normalize(vec3(-0.13,0.66,-0.74)),color:#72caff*0.57,ambient:0.53,shadow_range:38.0}
  fog {color:#344770,density:0.0173,falloff:0.03,base:0.5,shafts:0.0,rain:0.287}
  grade {exposure:1.09,bloom:0.245,vignette:0.73,saturation:1.01}
  reflection {height:0.0}
  for i in 0..16 {
    let side=f32((i%2)*2-1)
    let z=frontage(i).z
    let c=shopLight(i)
    light {at:vec3(side*4.41,2.3,z),color:mix(c,#ffa561,0.19)*8.94,radius:6.52,size:1.0}
  }
  // Keep moving and grazing highlights in the direct pass.
  light {at:vec3(1.9,2.0,2.96),color:#eaebff*2.92,radius:5.42,size:1.62}
  light {at:vec3(-2.29,0.62,4.81),color:#ff0b26*0.86,radius:3.37,size:0.36}
  light {at:vec3(2.58,0.62,-6.24),color:#ff0b26*2.3,radius:3.1,size:0.36}
  light {at:vec3(-2.51,0.62,-23.86),color:#ff0b26*2.3,radius:3.1,size:0.36}
  light {at:vec3(0.26,4.49,-4.3),color:TEAL*(10.0+sin(tide*2.0)),radius:8.0,size:1.5}
  light {at:vec3(0.0,4.1,-17.56),color:PINK*12.0,radius:7.0,size:1.2}
  for i in 0..3 { light {at:terminal(i)+vec3(0.0,1.8,0.0),color:if i==stage { SIGNAL*1.19 } else { TEAL*0.4 },radius:2.6,size:0.35} }
  if gizmo { space.axes(translate(terminal(0)),1.3);space.grid(translate(terminal(0)),1.0,4) }
  if hud { overlay() }
}
fn overlay() {
  let size=hud_size()
  let ink=vec4(0.89,0.98,1.0,0.94)
  let acid=vec4(0.88,1.0,0.36,1.0)
  let dim=vec4(0.02,0.046,0.087,0.68)
  rect(vec2(34.0,34.0),vec2(3.0,48.0),acid,0.0)
  text(vec2(51.0,32.0),12.0,acid,LEFT,"N I G H T P O R T     /     0 9")
  text(vec2(51.0,54.0),21.0,ink,LEFT,"夜港    潮汐信使")
  text(vec2(size.x-36.0,31.0),21.0,ink,RIGHT,"{elapsed:.1} s")
  text(vec2(size.x-36.0,59.0),13.0,acid,RIGHT,"信标接入    {stage} / 3")
  if stage<3 {
    let dest=terminal(stage)
    let d=distance(here,dest)
    let xy=hud_project(dest+vec3(0.0,2.18,0.0))
    if xy.z>0.0 && xy.x>68.0 && xy.x<size.x-68.0 && xy.y>91.0 && xy.y<619.0 {
      let q=xy.xy
      line(q+vec2(-7.0,0.0),q+vec2(0.0,7.0),2.4,acid)
      line(q+vec2(7.0,0.0),q+vec2(0.0,7.0),2.4,acid)
      rect(q-vec2(48.0,35.0),vec2(96.0,25.0),dim,5.0)
      text(q-vec2(0.0,31.0),14.0,acid,CENTER,"{d:.1} m")
    } else {
      let behind=yaw(heading)*(dest-here)
      if behind.x>0.0 { text(vec2(size.x-26.0,342.0),18.0,acid,RIGHT,"{d:.1} m   ▶") }
      else { text(vec2(26.0,342.0),18.0,acid,LEFT,"◀   {d:.1} m") }
    }
    if d<2.15 {
      rect(vec2(size.x*0.5-101.0,556.0),vec2(202.0,39.0),acid,4.0)
      text(vec2(size.x*0.5,565.0),16.0,vec4(0.0,0.03,0.04,1.0),CENTER,"[ E ]    接入信标")
    }
    text(vec2(39.0,641.0),16.0,ink,LEFT,"沿街接入三座信标，恢复港区通信")
    text(vec2(39.0,669.0),13.0,ink,LEFT,"WASD  移动     拖动  观察     SHIFT  冲刺     E  接入     R  重来     H  隐藏")
  } else {
    rect(vec2(size.x*0.5-181.0,562.0),vec2(362.0,112.0),dim,6.0)
    text(vec2(size.x*0.5,584.0),24.0,acid,CENTER,"港区已重新联网")
    text(vec2(size.x*0.5,627.0),15.0,ink,CENTER,"用时 {elapsed:.1} s      /      R   再跑一次")
  }
}
