// NIGHTPORT / 潮汐信使 — a courier run through the floating tidal exchange.
use gt from "../atelier/gt.wl"
use s from "../shared/shapes.wl"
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
mesh Block { s.box(vec3(0.0),vec3(1.0),NO_ROTATION) }
mesh Pipe { s.cylinder(vec3(0.0,-1.0,0.0),1.0,1.0,2.0,14) }
mesh Street { vert(vec3(-9.0,0.0,14.0));vert(vec3(9.0,0.0,14.0));vert(vec3(9.0,0.0,-78.0));vert(vec3(-9.0,0.0,-78.0));quad(0,1,2,3) }
patch Cable(u,v) { return p.conduit(u,v,vec2(-7.0,0.0),vec2(0.0,-3.9),vec2(7.0,0.42),0.028) }
patch Shade(u,v) { return p.lathe(u,v*0.84-0.42,0.19+0.119*sin(PI*v)+0.009*cos(v*TAU*16.0)) }
patch Trim(u,v) spans(8,1) {
  let x=p.rounded(u,vec2(0.327,0.38),0.086)
  return vec3(x,-0.34*v)
}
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
material Lacquer {
  surface(f) {
    let grime=n.value2((f.world.xy+f.world.zz*0.3)*3.3)
    return Surface{albedo:f.tint.xyz*(0.67+0.46*grime),metal:0.71,rough:0.22+0.22*grime,normal:f.normal}
  }
}
material Glass {
  surface(f) {
    let v=vec2(f.world.z,f.world.y)
    let pane=fract(v*vec2(1.62,0.52))
    let grunge=n.value2(v*vec2(81.0,4.73))
    let blinds=smoothstep(0.69,0.73,fract(v.y*10.0+0.4))
    let clutter=n.value2(floor(v*vec2(5.0,4.0)))
    let bands=step(0.65,clutter)*step(0.55,fract(v.y*2.0))
    let lit=(0.34+clutter*0.46+grunge*0.16-bands*0.39)*(1.0-blinds*0.4)*pane.y
    return Surface{albedo:#183045,glow:f.tint.xyz*lit,normal:f.normal,metal:0.71,rough:0.13}
  }
}
material Lamp {
  surface(f) { return Surface{albedo:vec3(0.0),normal:f.normal,unlit:true,glow:f.tint.xyz} }
}
material Paper {
  surface(f) {
    let ribs=0.68+0.32*cos(f.uv.y*TAU*16.0)
    let seam=abs(fract(f.uv.x*12.0)-0.5)
    let weight=(1.0-0.22*smoothstep(0.463,0.49,seam))*(0.75+0.25*abs(dot(f.view,f.normal)))
    return Surface{albedo:#401816,normal:f.normal,glow:f.tint.xyz*(0.24+2.5*sin(PI*f.uv.y))*ribs*weight,unlit:true}
  }
}
material Sign {
  surface(f) {
    let uv=vec2(f.local.x,-f.local.y)*0.64+vec2(0.5)
    let ink=label_mask("潮|汐|港|夜|電|機|修|理|麺|酒|場|水|母|局|開|店|波|光|海|NIGHTPORT|KAI  /  09|24H|NOODLES|PULSE|DRIFT|07|02|03|01|生|鮮|超|市|SUSHI|MOTEL|薬|浴|湯|金|星|TIDE|南|北|岸|区|雲|LIFT",i32(f.tint.w),uv,log2(max(1.0,f.dist*0.19)))
    let edge=max(abs(f.local.x),abs(f.local.y))
    let rim=smoothstep(0.947,0.956,edge)*(1.0-smoothstep(0.964,0.982,edge))
    let base=finish.panelTint(f.local.xy,vec3(0.012),vec3(0.075),0.042)
    let c=f.tint.xyz*(vec3(ink*(3.82+0.32*cos(f.world.y*124.0))+0.92*rim)+base)
    return Surface{albedo:INK,normal:f.normal,unlit:true,glow:c}
  }
}
material District {
  surface(f) {
    let coord=vec2(f.world.x+f.world.z,f.world.y)
    let q=coord*vec2(1.37,0.71)
    let k=floor(q)
    let id=n.hash2(i32(k.x),i32(k.y))
    let uv=fract(q)
    let win=step(0.18,uv.x)*step(0.26,uv.y)*step(uv.y,0.74)
    let band=step(0.945,fract(coord.y*0.083))
    let lights=n.hash2(i32(k.y),i32(k.x/4.0))
    let c=mix(#ffb468,f.tint.xyz,step(0.48,lights))*win*step(0.61,id)*id*id
    let ribs=step(0.934,fract(coord.y*4.0))
    let slot=step(0.83,fract(coord.x*0.176))
    let trim=step(0.97,fract(coord.x*0.125))
    return Surface{albedo:#28364c*(1.0-0.58*ribs),metal:0.56,rough:0.4,normal:f.normal,glow:c*(1.0-0.76*slot)+f.tint.xyz*(0.056*trim+0.09*band)}
  }
}
material Asphalt {
  surface(f) {
    let x=abs(f.world.x)
    let z=f.world.z
    let st=f.world.xz
    let grit=finish.grain(st,f.dist)
    let q=n.value2(st*vec2(1.8,0.98))
    let pool=smoothstep(0.22,0.75,q+grit*0.31)
    let edge=step(abs(x-3.53),0.055)
    let paint=step(abs(x-0.12),0.065)*step(0.16,fract(z/2.4))+edge
    let crossing=step(abs(fract((z+6.3)*0.044)-0.5),0.064)*step(fract(x*1.38),0.6)*step(x,3.2)
    let color=mix(#10151c,#c08324,paint*(0.51+0.42*q+0.33*grit))
    let joints=step(0.988,fract(z*0.39))*step(2.8,x)
    let base=mix(color,#98a2a6,crossing*(0.6+grit))*(1.13+grit*0.41-joints*0.68)
    let origin=if z> -3.35 {vec2(-2.29,2.24)} else {if z> -17.85 {vec2(2.58,-9.0)} else {vec2(-2.51,-26.7)}}
    let under=gt.contact(st-origin)
    return Surface{albedo:base*under,metal:0.24,rough:0.41-0.32*pool,normal:finish.wet(st,f.dist,tide),mirror:(0.46+pool*0.54)*under,ao:under}
  }
}
material Pulse {
  surface(f) {
    let a=abs(cos(f.uv.x*PI*12.0))
    let wire=pow(a,45.0)
    let rim=pow(1.0-saturate(dot(f.normal,f.view)),2.7)
    let wave=pow(0.5+0.5*sin(f.uv.y*33.0-tide*2.7+sin(f.uv.x*TAU*12.0)),3.0)
    let dot_=n.hash2(i32(f.uv.x*160.0),i32(f.uv.y*46.0))
    let c=mix(#073878,#0aa6c2,wave)*0.43+TEAL*(0.7*wire+1.2*rim+step(0.95,dot_)*0.6)+#d0ffff*pow(1.0-f.uv.y,28.0)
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
sky(d) {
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

part Plate(x:vec3,h:vec3,c:vec3) { place Block with Lacquer at transform(x,NO_ROTATION,h) tint vec4(c,1.0) }
part Neon(x:vec3,h:vec3,c:vec3) { place Block with Lamp at transform(x,NO_ROTATION,h) tint vec4(c,1.0) }
part Post(x:vec3,h:f32,r:f32,c:vec3) { place Pipe with Lacquer at transform(x,NO_ROTATION,vec3(r,h,r)) tint vec4(c,1.0) }
part Strut(a:vec3,b:vec3,r:f32,col:vec3) {
  place Pipe with Lacquer at transform((a+b)*0.5,rotation_between(vec3(0.0,1.0,0.0),normalize(b-a)),vec3(r,distance(a,b)*0.5,r)) tint vec4(col,1.0)
}
part Word(x:vec3,k:i32,w:f32,h:f32,r:quat,c:vec3) {
  place Block with Sign at transform(x,r,vec3(w,h,0.009)) tint vec4(c,f32(k))
}
part Blade(side:f32,w:f32,c:vec3,top:i32,mid:i32,low:i32) {
  let x=vec3(0.0)
  mount Plate(x,vec3(w+0.076,w*3.0+0.09,0.127),INK)
  mount Neon(x+vec3(-side*(w+0.051),0.0,0.0),vec3(0.016,w*3.0,0.126),c)
  for i in 0..3 {
    let q=x+vec3(0.0,w*2.0*f32(1-i),0.15)
    let k=if i==0 { top } else { if i==1 { mid } else { low } }
    mount Word(q,k,w,w,NO_ROTATION,c)
    mount Word(q-vec3(0.0,0.0,0.3),k,w,w,yaw(PI),c)
    mount Plate(q+vec3(side*0.85,0.0,-0.17),vec3(0.86,0.05,0.07),STEEL)
  }
}
fn shopLight(id:i32)->vec3 {
  if id==2 { return #ff8b38 }
  if id==3 { return #43f6ff }
  if id==5 { return #9964ff }
  if id==4 { return #ff3254 }
  return if id%4==0 { AMBER } else { if id%4==1 { PINK } else { if id%4==2 { ICE } else { TEAL } } }
}
part Lantern(c:vec3) {
  place Shade with Paper tint vec4(c,1.0)
  mount Post(vec3(0.0,0.44,0.0),0.08,0.177,INK)
  mount Post(vec3(0.0,-0.42,0.0),0.048,0.143,INK)
  mount Post(vec3(0.0,-0.56,0.0),0.091,0.018,AMBER)
}
// Turn a profile around Y. The same generatrix works for seat, plinth
// and vessel. Rings retain their sharp creases at mechanical joins.
const UP:vec3=vec3(0.0,1.0,0.0)
const BAR:f32=1.094
const PEDESTAL_PROFILE:[vec2;11]=[vec2(0.0,0.177),vec2(0.018,0.186),vec2(0.033,0.171),vec2(0.05,0.088),vec2(0.086,0.056),vec2(0.11,0.042),vec2(0.48,0.037),vec2(0.52,0.052),vec2(0.571,0.175),vec2(0.59,0.214),vec2(0.612,0.214)]
mesh Pedestal {
  crease(32deg)
  var prev=-1
  for i in 0..11 { prev=form.turn(prev,PEDESTAL_PROFILE[i],16) }
  for i in 0..3 {
    let a=TAU*f32(i)/3.0
    form.rod(UP*0.157,vec3(0.159*sin(a),0.192,0.159*cos(a)),0.009,0.01,5)
  }
  prev=form.turn(-1,vec2(0.177,0.154),18)
  prev=form.turn(prev,vec2(0.19,0.166),18)
  prev=form.turn(prev,vec2(0.201,0.154),18)
  prev=form.turn(prev,vec2(0.191,0.142),18)
  prev=form.turn(prev,vec2(0.177,0.154),18)
}
const CUSHION_PROFILE:[vec2;7]=[vec2(0.611,0.212),vec2(0.626,0.232),vec2(0.67,0.232),vec2(0.692,0.22),vec2(0.698,0.198),vec2(0.69,0.188),vec2(0.68,0.106)]
mesh Cushion {
  var prev=-1
  for i in 0..7 { prev=form.turn(prev,CUSHION_PROFILE[i],20) }
  form.cap(prev,20,false)
}
const FLACON_PROFILE:[vec2;8]=[vec2(0.0,0.063),vec2(0.016,0.073),vec2(0.201,0.073),vec2(0.237,0.053),vec2(0.261,0.028),vec2(0.337,0.024),vec2(0.34,0.031),vec2(0.361,0.031)]
mesh Flacon {
  var prev=-1
  for i in 0..8 { prev=form.turn(prev,FLACON_PROFILE[i],12) }
  form.cap(prev,12,false)
}
mesh Worktop { form.bezel(translate(vec3(0.0)),vec3(0.51,0.054,2.52),0.039,0.013,3) }
part Bottle(c:vec3) {
  place Flacon with Lacquer tint vec4(#152b30,1.0)
  mount Post(UP*0.125,0.054,0.074,c)
}
part Stool(seat:vec3) {
  place Pedestal with Lacquer tint vec4(STEEL,1.0)
  place Cushion with Lacquer tint vec4(seat,1.0)
}
part Counter(side:f32,c:vec3,id:i32) {
  place Worktop with Lacquer at translate(vec3(-side*0.24,BAR-0.054,0.0)) tint vec4(STEEL,1.0)
  for i in 0..3 {
    let foot=vec3(-side*0.42,0.162,f32(i)*2.34-2.34)
    mount Post(foot+UP*0.412,0.412,0.053,INK)
  }
  mount Neon(vec3(-side*0.734,0.997,0.0),vec3(0.018,0.012,2.47),c*0.85)
  for i in 0..4 {
    let a=vec3(-side*1.114,0.162,f32(i)*1.3-1.95)
    mount Stool(if id%2==0 {#922d23} else {#14353c}) at translate(a)
  }
  for i in 0..9 {
    let offset=f32(i/3)*1.56-1.73+f32(i%3)*0.19
    let q=vec3(-side*(0.26+0.177*n.hash(id+i)),BAR,offset)
    mount Bottle(if i%3==0 {AMBER} else {c}) at Transform{pos:q,scale:vec3(0.72+0.34*n.hash(i*3))}
  }
}
part Shop(side:f32,j:i32) {
  let id=j*2+i32(side*0.5+0.5)
  let color=shopLight(id)
  let wall=vec3(6.2*side,0.0,0.0)
  let face=yaw(-side*PI*0.5)
  let door=wall+vec3(0.0,1.42,0.0)
  mount Plate(door+vec3(0.6*side,1.0,0.0),vec3(0.45,2.44,3.25),ALLOY)
  place Block with Glass at transform(door+vec3(0.12*side,0.0,0.0),NO_ROTATION,vec3(0.05,1.04,2.87)) tint vec4(color,1.0)
  for i in 0..10 {
    let u=f32(i)*0.61-2.75
    mount Plate(door+vec3(0.0,0.0,u),vec3(0.12,1.25,0.026),INK)
    if i%3==0 {
      mount Neon(door+vec3(-side*0.026,0.66,u+0.28),vec3(0.034,0.036,0.22),color*3.2)
    }
  }
  for i in 0..3 { mount Plate(door+vec3(0.0,f32(i)*1.05-1.05,0.0),vec3(0.14,0.06,3.2),INK) }
  let canopy=wall+vec3(-side*0.52,2.98,0.0)
  mount Plate(canopy,vec3(0.71,0.12,3.21),INK)
  mount Neon(canopy+vec3(-side*0.67,-0.125,0.0),vec3(0.044,0.035,3.12),color*2.7)
  for i in 0..21 {
    mount Plate(canopy+vec3(-side*0.09,0.12,0.30*f32(i)-3.0),vec3(0.75,0.042,0.024),STEEL)
  }
  let k=if id%4==0 {22} else {if id%4==1 {24} else {if id%4==2 {20} else {23}}}
  mount Word(wall+vec3(-side*0.2,3.87,0.0),if id>4 {33+id%2} else {k},2.21,0.41,face,color)
  if id%4==0 || id%4==3 || id==2 {
    for i in 0..5 {
      let socket=canopy+vec3(-side*0.31,-0.12,f32(i)*1.18-2.36)
      mount Lantern(if id%4==3 { #fc1b6b } else { #ff5b17 }) at space.mate(translate(socket),translate(UP*0.52))
    }
    mount Counter(side,color,id) at translate(wall)
  } else {
    for i in 0..16 {
      mount Plate(door+vec3(-side*0.145,f32(i)*0.14-1.05,-1.31),vec3(0.064,0.059,1.21),ALLOY)
    }
    mount Word(door+vec3(-side*0.25,0.21,1.02),21,0.71,0.28,face,color)
  }
  let tower=wall+vec3(side*2.89,20.0,0.0)
  place Block with District at transform(tower,NO_ROTATION,vec3(2.77,15.2,3.248)) tint vec4(mix(color,ICE,0.56),1.0)
  for i in 0..6 {
    let q=wall+vec3(-side*0.23,4.87+f32(i)*3.94,0.0)
    mount Plate(q,vec3(0.51,0.106,3.23),INK)
    if (i+id)%3==0 { mount Neon(q-vec3(side*0.502,0.02,0.0),vec3(0.013,0.014,2.84),color*2.0) }
  }
  for i in 0..3 {
    let q=wall+vec3(-side*0.37,9.21,3.02-f32(i)*0.199)
    mount Post(q,9.12,0.091,STEEL)
    for b in 0..6 { mount Post(q+vec3(0.0,3.1*f32(b)-7.77,0.0),0.056,0.12,INK) }
  }
  let vent=wall+vec3(-side*0.27,5.81,-1.38)
  mount Plate(vent,vec3(0.44,0.66,1.21),STEEL)
  for i in 0..9 { mount Plate(vent+vec3(-side*0.44,0.117*f32(i)-0.49,0.0),vec3(0.081,0.039,1.082),INK) }
  let at_=wall+vec3(-side*(1.33+n.hash(id)*0.79),5.12+2.13*n.hash(id),1.17)
  if id==2 { mount Blade(side,0.64,#ff3116,3,9,10) at translate(at_+vec3(0.0,-0.33,0.0)) }
  if id==3 { mount Blade(side,0.62,#00fcff,0,1,2) at translate(at_) }
  if id==4 { mount Blade(side,0.43,#ffc969,18,30,32) at translate(at_) }
  if id==5 { mount Blade(side,0.72,#ff1385,4,36,37) at translate(at_) }
  if id==6 { mount Blade(side,0.65,TEAL,5,6,7) at translate(at_) }
  if id==7 { mount Blade(side,0.46,AMBER,38,39,13) at translate(at_) }
  if id>8 && id%3!=0 { mount Blade(side,0.51,color,if side>0.0 {41} else {42},43,44) at translate(at_) }
  let step_=vec3(4.08*side,0.08,0.0)
  mount Plate(step_+vec3(1.31*side,0.0,0.0),vec3(1.438,0.081,3.25),ALLOY)
  for i in 0..11 {
    let q=step_+vec3(-0.14*side,0.012,f32(i)*0.59-2.96)
    mount Plate(q,vec3(0.08,0.092,0.284),STEEL)
    if i%3==1 { mount Neon(q-vec3(side*0.09,0.0,0.0),vec3(0.016,0.024,0.135),color*1.75) }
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
part Skyline() {
  for i in 0..26 {
    let h=17.0+n.hash(i+7)*27.0
    let x=vec3((n.hash(i)-0.5)*59.0,h-4.0,-51.0-n.hash(i+67)*24.0)
    place Block with District at transform(x,NO_ROTATION,vec3(2.66,h,3.4)) tint vec4(ICE,1.0)
    mount Neon(x+vec3(-2.68,0.0,3.41),vec3(0.042,h,0.047),if i%3==0 {PINK} else {TEAL})
  }
}
part Overhead() {
  for i in 0..4 {
    let z=4.0-f32(i)*12.6
    for j in 0..6 {
      place Cable with Lacquer at transform(vec3(0.0,7.69+f32(j)*0.21,z-0.21*f32(j)),yaw(f32(j)*0.066),vec3(1.0,0.84+1.1*n.hash(j),1.0)) tint vec4(INK,1.0)
    }
  }
  let axis=axis_angle(vec3(1.0,0.0,0.0),PI*0.5)
  for i in 0..7 {
    let q=vec3(0.0,0.3,-40.7-f32(i)*1.05)
    place Hoop with Lamp at transform(q,axis,vec3(5.78,2.66,5.78)) tint vec4(if i==0 {AMBER*5.6} else {ICE*1.9},1.0)
  }
  for i in 0..2 {
    let side=f32(2*i-1)
    for k in 0..6 {
      let q=vec3(side*5.06,8.5,-f32(k)*7.53)
      mount Post(q,3.1,0.126,ALLOY)
      mount Neon(q+vec3(-side*0.129,1.03,0.0),vec3(0.04,1.82,0.046),if k%3==2 {PINK} else {ICE})
      mount Strut(q+vec3(0.0,2.0,0.0),q+vec3(side*1.13,3.62,0.0),0.11,ALLOY)
    }
  }
}
part Footbridge() {
  let bridge=vec3(0.0)
  mount Plate(bridge,vec3(7.0,0.24,1.56),ALLOY)
  for i in 0..17 {
    let q=bridge+vec3(f32(i)*0.78-6.23,0.0,1.56)
    mount Strut(q,q+vec3(0.0,1.14,0.0),0.031,STEEL)
    mount Strut(q,q+vec3(0.6,0.0,-3.07),0.07,STEEL)
  }
  mount Plate(bridge+vec3(0.0,1.15,1.54),vec3(6.27,0.046,0.051),INK)
  mount Neon(bridge+vec3(0.0,-0.19,1.57),vec3(6.16,0.028,0.025),PINK*2.0)
  mount Word(bridge+vec3(0.0,0.59,1.66),19,2.37,0.61,NO_ROTATION,AMBER)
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
    place Trim with Lacquer at translate(pos+vec3(0.0,1.23,0.18)) tint vec4(STEEL,1.0)
    mount Post(pos+vec3(0.0,0.61,0.0),0.61,0.164,INK)
    mount Plate(pos+vec3(0.0,1.23,0.0),vec3(0.287,0.363,0.186),STEEL)
    mount Word(pos+vec3(0.0,1.24,0.19),if i==0 {28} else {25+i},0.274,0.18,NO_ROTATION,ICE)
    place Block with Scanner at transform(pos+vec3(0.0,1.65,0.0),NO_ROTATION,vec3(0.31,0.046,0.179)) tint vec4(TEAL,f32(i))
    place Hoop with Scanner at transform(pos+vec3(0.0,0.017,0.0),NO_ROTATION,vec3(0.59,1.2,0.59)) tint vec4(TEAL,f32(i))
}
world {
  mount Market()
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
  fog {color:#3f5886,density:0.0195,falloff:0.03,base:0.5,shafts:0.0,rain:0.287}
  grade {exposure:1.14,bloom:0.36,vignette:0.78,saturation:1.06}
  reflection {height:0.0}
  for i in 0..16 {
    let side=f32((i%2)*2-1)
    let z=frontage(i).z
    let c=shopLight(i)
    light {at:vec3(side*4.41,2.3,z),color:c*11.0,radius:6.52,size:1.0}
  }
  // 16 storefronts, 7 overheads, 4 car lights, 2 street lights, 3 beacons.
  for i in 1..8 {
    let side=f32(i%2*2-1)
    light {at:vec3(side*3.65,5.43,6.07-f32(i)*4.32),color:(if i%2==1 {PINK} else {ICE})*6.0,radius:5.4,size:0.61}
  }
  light {at:vec3(1.9,2.0,2.96),color:#eaebff*2.92,radius:5.42,size:1.62}
  light {at:vec3(-2.29,0.62,4.81),color:#ff0b26*2.8,radius:3.37,size:0.36}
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
  text(vec2(51.0,32.0),12.0,acid,LEFT,"N I G H T P O R T     /     0 7")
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
