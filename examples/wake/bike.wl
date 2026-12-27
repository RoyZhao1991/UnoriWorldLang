use m from "std/form"
use s from "../shared/shapes.wl"
use kit from "std/stock"
use n from "std/noise"
const BLACK:vec3=#11171d
const RUBBER:vec3=#161d21
const AL:vec3=#9aabad
const WHITE:vec3=#eff5e9
const X:vec3=vec3(1.0,0.0,0.0)
const Y:vec3=vec3(0.0,1.0,0.0)
const Z:vec3=vec3(0.0,0.0,1.0)
spline chine{
 -1.72:[0.028,0.41,0.018,0.016]
 -1.52:[0.277,0.301,0.13,0.12]
 -1.08:[0.492,0.138,0.251,0.194]
 -0.48:[0.584,0.061,0.277,0.185]
 0.32:[0.615,0.027,0.259,0.16]
 1.12:[0.565,0.046,0.232,0.121]
 1.48:[0.49,0.071,0.191,0.103]
 1.58:[0.422,0.085,0.151,0.068]
}
spline fairing{
 -1.69:[0.012,0.42,0.008,0.014]
 -1.33:[0.345,0.345,0.112,0.172]
 -0.89:[0.494,0.279,0.14,0.364]
 -0.65:[0.462,0.234,0.131,0.486]
 -0.38:[0.366,0.218,0.096,0.358]
 0.06:[0.25,0.184,0.086,0.224]
 0.66:[0.316,0.19,0.084,0.252]
 1.13:[0.367,0.189,0.064,0.23]
 1.36:[0.271,0.188,0.083,0.095]
}
spline seat{
 -0.32:[0.085,0.45,0.032,0.068]
 -0.05:[0.153,0.399,0.07,0.108]
 0.26:[0.197,0.377,0.061,0.117]
 0.56:[0.221,0.427,0.092,0.147]
 0.83:[0.251,0.432,0.119,0.118]
 1.113:[0.267,0.402,0.093,0.098]
 1.24:[0.217,0.368,0.064,0.047]
}
fn shell(kind:i32,first:f32,last:f32,steps:i32){
 var prev=0
 for j in 0..steps+1{
   let z=mix(first,last,f32(j)/f32(steps))
   let r=if kind==0{chine(z)}else if kind==1{fairing(z)}else{seat(z)}
   var start=0
   for i in 0..36{
     let a=TAU*f32(i)/36.0
     let u=cos(a)
     let v=sin(a)
     let x=r.x*sign(u)*pow(abs(u),if kind==2{0.66}else{0.78})*(1.0+min(0.0,v)*(if kind==0{0.44}else{0.08}))
     let y=r.y+sign(v)*pow(abs(v),if kind==1{1.14}else{0.69})*(if v>0.0{r.w}else{r.z})
     let ix=vert(vec3(x,y,z))
     if i==0{start=ix}
   }
   if j==0{m.cap(start,36,true)}else{m.bridge(prev,start,36,true,false)}
   if j==steps{m.cap(start,36,false)}
   prev=start
 }
}
mesh Hull{shell(0,-1.72,1.58,42);seal()}
mesh Hood{shell(1,-1.69,1.36,42);seal()}
mesh Saddle{shell(2,-0.32,1.24,27);seal()}
mesh Cable{
 for side in 0..2{
   let k=f32(2*side-1)
   var prev=0
   for j in 0..32{
     let z= -1.63+3.19*f32(j)/31.0
     let r=chine(z)
     let ix=m.ellipse(translate(vec3(k*r.x,r.y+0.027,z)),vec2(0.035,0.033),8)
     if j>0{m.bridge(prev,ix,8,true,false)}
     prev=ix
   }
   m.bezel(translate(vec3(0.411*k,0.195,0.35)),vec3(0.132,0.024,0.695),0.019,0.006,3)
   m.rod(vec3(k*0.25,0.342,0.84),vec3(k*0.35,0.293,1.23),0.024,0.023,10)
   m.rod(vec3(k*0.35,0.293,1.23),vec3(k*0.218,0.251,1.373),0.022,0.023,10)
   m.rod(vec3(k*0.229,0.16,1.509),vec3(k*0.229,0.125,1.603),0.061,0.055,14)
   for j in 0..5{m.box(vec3(k*0.327,0.346+0.027*f32(j),-0.64),vec3(0.109,0.012,0.081),axis_angle(Y,0.36*k))}
 }
 m.bezel(translate(vec3(0.0,0.178,1.391)),vec3(0.477,0.028,0.15),0.022,0.008,3)
 m.rod(vec3(0.0,0.54,-0.53),vec3(0.0,0.933,-0.588),0.13,0.068,16)
 m.rod(vec3(-0.47,0.92,-0.546),vec3(0.47,0.92,-0.546),0.031,0.031,12)
 for j in 0..6{m.box(vec3(0.0,0.203,1.285+f32(j)*0.037),vec3(0.413,0.005,0.008),NO_ROTATION)}
}
mesh Dash{
 m.bezel(transform(vec3(0.0,0.937,-0.522),axis_angle(X,-0.77),vec3(1.0)),vec3(0.145,0.083,0.027),0.019,0.012,5)
 for i in 0..2{
  let d=f32(i*2-1)
  m.rod(vec3(0.244*d,0.922,-0.548),vec3(0.299*d,0.922,-0.548),0.053,0.053,12)
  m.rod(vec3(0.26*d,0.932,-0.58),vec3(0.408*d,0.953,-0.645),0.011,0.008,10)
 }
}
mesh Screen{
 m.bezel(transform(vec3(0.0,0.961,-0.498),axis_angle(X,-0.77),vec3(1.0)),vec3(0.123,0.063,0.007),0.018,0.006,4)
}
material Tach{
 surface(f){
   let x=f.local.x
   let y=f.local.y-0.961
   let arc=length(vec2(x,(y+0.112)*1.39))
   let band=abs(arc-0.174)<0.017 && abs(x)<0.108 && fract(x*107.0)<0.78
   let col=if x< -0.107+0.22*f.tint.x{if x>0.051{#ff4e04}else{#bcff34}}else{#354956}
   return Surface{albedo:#02121e,normal:f.normal,rough:0.195,glow:if band{col*1.93}else{vec3(0.0)}}
 }
}
mesh Hardware{
 for j in 0..2{
   let d=f32(2*j-1)
   for i in 0..2{
     let x=d*(0.249+0.047*f32(i))
     m.loopTube(vec3(x,0.922,-0.548),Y*0.054,Z*0.054,0.004,0.001)
     m.rod(vec3(d*0.26,0.968,-0.549+0.028*f32(i)),vec3(d*0.26,0.979,-0.549+0.028*f32(i)),0.009,0.009,6)
   }
 }

 m.loopTube(vec3(0.0,0.046,1.617),X*0.103,Y*0.103,0.019,0.002)
 m.loopTube(vec3(0.0,0.046,1.652),X*0.086,Y*0.086,0.009,0.002)
 for j in 0..2{
   let d=f32(2*j-1)
   m.loopTube(vec3(d*0.229,0.128,1.61),X*0.052,Y*0.052,0.008,0.002)
   m.rod(vec3(d*0.23,0.287,1.323),vec3(d*0.18,0.286,1.398),0.012,0.012,7)
   m.rod(vec3(d*0.38,0.17,1.54),vec3(d*0.38,0.19,1.59),0.017,0.017,10)
 }
 m.rod(vec3(-0.18,0.286,1.398),vec3(0.18,0.286,1.398),0.012,0.012,8)
}
mesh Rear{
 for i in 0..2{
   let d=f32(i*2-1)
   m.bezel(transform(vec3(0.225*d,0.281,1.336),axis_angle(Y,0.49*d),vec3(1.0)),vec3(0.094,0.018,0.014),0.013,0.004,3)
 }
}
mesh Soft{s.ball(vec3(0.0),1.0,22,0.0,0.0)}
mesh Visor{
 for j in 0..9{for i in 0..29{
   let a=f32(i)*3.67/28.0-1.835
   let h=f32(j)/8.0
   let r=0.99+0.04*sin(h*PI)
   let pos=vec3(0.154*r*sin(a),0.063-h*(0.127-0.034*abs(sin(a))),-0.187*r*cos(a))
   let k=vert(pos)
   if i>0 && j>0{quad(k-30,k-29,k,k-1)}
 }}
}
mesh Lid{
 m.loopTube(vec3(0.0,-0.109,0.0),X*0.121,Z*0.135,0.013,0.002)
 m.bezel(translate(vec3(0.0,0.012,0.166)),vec3(0.065,0.013,0.013),0.011,0.004,3)
 for j in 0..2{
   let d=f32(j*2-1)
   m.rod(vec3(0.137*d,0.0,0.0),vec3(0.159*d,0.0,0.0),0.029,0.022,10)
   m.bezel(translate(vec3(0.061*d,0.122,0.058)),vec3(0.016,0.012,0.057),0.009,0.004,2)
 }
}
material Lacquer{
 surface(f){
   let p=f.local
   let band=abs(p.x)*0.63+0.23*p.z+p.y*0.63
   let trim=1.0-smoothstep(0.04,0.049,abs(band-0.485))
   let lip=1.0-smoothstep(0.013,0.017,abs(band-0.568))
   let tail=smoothstep(0.71,0.75,p.z)
   let stripe=1.0-smoothstep(0.021,0.026,abs(p.x+0.18))
   let ink=mix(mix(f.tint.xyz,#fff8e5,trim),#111820,saturate(lip+stripe*tail))
   return Surface{normal:f.normal,albedo:ink,clearcoat:0.96,coat_rough:0.075,rough:0.256,metal:0.196}
 }
}
material Poly{
 surface(f){
   return Surface{normal:f.normal,albedo:f.tint.xyz,metal:f.tint.w,rough:0.375-0.187*f.tint.w,clearcoat:0.45}
 }
}
material Neoprene{
 surface(f){
   let k=n.value3(f.local*172.0)
   let edge=abs(f.local.x)
   let piping=smoothstep(0.105,0.11,edge)*(1.0-smoothstep(0.114,0.12,edge))*f.tint.w
   return Surface{normal:f.normal,albedo:mix(f.tint.xyz,#eff4ec,piping)*(0.82+0.32*k),rough:0.55+0.14*k,sheen:0.12}
 }
}
material Helmet{
 surface(f){
   let p=f.local
   let stripe=abs(p.x+0.12*p.y)
   let trim=abs(stripe-0.31)<0.047 || abs(stripe-0.56)<0.018
   let lid=p.y+0.19*abs(p.x)< -0.4
   let col=if lid || stripe<0.225{BLACK}else if trim{#fb4c0d}else{WHITE}
   return Surface{normal:f.normal,albedo:col,metal:0.16,rough:0.17,clearcoat:1.0,coat_rough:0.056}
 }
}
material Glass two_sided{
 surface(f){
   return Surface{normal:f.normal,albedo:mix(#102131,#be5920,saturate(f.local.y*6.0+0.2)),rough:0.092,metal:0.93,clearcoat:0.87}
 }
}
part Pad(p:vec3,h:vec3,r:quat,col:vec3){
  place Soft with Neoprene at transform(p,r,h) tint vec4(col,0.0)
}
// A swept, tapered wetsuit sleeve. The larger end meets the proximal joint.
mesh Limb{
 var prev=0
 for i in 0..16{
   let u=f32(i)/15.0
   let y=mix(-0.152,1.135,u)
   let r=0.15+0.82*sqrt(saturate(min(u,1.0-u)*7.8))*(1.0-0.25*u+0.13*sin(PI*u))
   let v=m.ellipse(transform(Y*y,axis_angle(X,-PI*0.5),vec3(1.0)),vec2(r,r*0.94),14)
   if i==0{m.cap(v,14,true)}else{m.bridge(prev,v,14,true,false)}
   if i==15{m.cap(v,14,false)}
   prev=v
 }
}
material Suit{
 surface(f){
   let u=f.local.y
   let stitch=1.0-smoothstep(0.018,0.046,abs(f.local.z+0.2))
   let stripe=smoothstep(0.11,0.115,u)*(1.0-smoothstep(0.19,0.2,u))
   let weave=n.value3(f.local*119.0)
   let base=mix(mix(f.tint.xyz,#3c4b53,stitch),#b3bfc2,stripe*0.46)
   return Surface{albedo:base*(0.78+0.42*weave),normal:f.normal,rough:0.42+0.15*weave,sheen:0.08}
 }
}
part Leg(a:vec3,b:vec3,r:f32,h:f32,col:vec3){
 let q=rotation_between(Y,normalize(b-a))
 place Limb with Suit at transform(a,q,vec3(r,distance(a,b),h)) tint vec4(col,0.0)
}
mesh Bib{
  // Rounded neoprene vest, curved back, padded shoulder yoke
  var prev=0
  for j in 0..14{
   let t=f32(j)/13.0
   let rad=0.157+0.051*smoothstep(0.17,0.82,t)-0.065*smoothstep(0.88,1.0,t)
   let k=m.ellipse(transform(vec3(0.0,0.06+0.452*t,0.0),axis_angle(X,-PI*0.5),vec3(1.0)),vec2(rad,0.128+0.02*sin(PI*t)),22)
   if j==0{m.cap(k,22,true)}else{m.bridge(prev,k,22,true,false)}
   if j==13{m.cap(k,22,false)}
   prev=k
  }
}
mesh Trim{
 for i in 0..2{
   let d=f32(i*2-1)
   m.rod(vec3(d*0.116,0.247,0.101),vec3(d*0.131,0.478,0.09),0.018,0.019,9)
 }
 for j in 0..2{
   var prev=0
   for i in 0..28{
     let t=f32(i)/27.0
     let p=vec3(0.185*cos(TAU*t),0.125+0.084*f32(j),0.15*sin(TAU*t))
     let k=m.ellipse(transform(p,yaw(-TAU*t),vec3(1.0)),vec2(0.012,0.023),6)
     if i>0{m.bridge(prev,k,6,true,false)}
     prev=k
   }
 }
}
mesh Numerals{
 for i in 0..2{
   let x=if i==0{-0.053}else{0.044}
   m.rod(vec3(x-0.029,0.427,0.145),vec3(x+0.033,0.427,0.145),0.01,0.01,7)
   m.rod(vec3(x+0.034,0.427,0.145),vec3(x+(if i==0{0.022}else{-0.016}),0.301,0.151),0.01,0.01,7)
 }
 m.rod(vec3(-0.082,0.427,0.145),vec3(-0.092,0.301,0.151),0.01,0.01,7)
 m.rod(vec3(-0.092,0.301,0.151),vec3(-0.031,0.301,0.151),0.01,0.01,7)
}
part Jacket(color:vec3,player:bool){
 place Bib with Neoprene tint vec4(color,1.0)
 place Trim with Poly tint vec4(BLACK,0.0)
 if player{place Numerals with Poly tint vec4(WHITE,0.0)}
}
part Head(color:vec3){
 place Soft with Helmet at transform(vec3(0.0),NO_ROTATION,vec3(0.151,0.165,0.177)) tint vec4(color,1.0)
 place Lid with Poly tint vec4(BLACK,0.18)
 place Visor with Glass
}
pub part Ski(col:vec3,roll:f32,fast:f32,player:bool,hide:bool){
 place Hull with Poly tint vec4(#192530,0.31)
 place Hood with Lacquer tint vec4(col,1.0)
 place Dash with Poly tint vec4(#141920,0.21)
 place Screen with Tach tint vec4(fast,0.0,0.0,1.0)
 place Cable with Poly tint vec4(RUBBER,0.01)
 place Saddle with Neoprene tint vec4(#1b222c,0.0)
 place Hardware with Poly tint vec4(AL,0.92)
 place Rear with kit.Lamp tint vec4(4.8,0.07,0.016,1.0)
 place Soft with Poly at transform(vec3(0.0,0.742,-0.71),axis_angle(X,0.56),vec3(0.242,0.145,0.084)) tint vec4(BLACK,0.43)
 let hip=vec3(-0.08*roll,0.59+fast*0.084,0.26-0.095*fast)
 let bend=quat_mul(axis_angle(Z,roll*0.53),axis_angle(X,-0.446-0.36*fast))
 let neck=hip+bend*vec3(0.0,0.535,0.0)
 if !hide{
   mount Pad(hip,vec3(0.194,0.138,0.187),bend,BLACK)
   mount Jacket(col,player) at transform(hip,bend,vec3(1.0))
   mount Leg(neck-0.083*Y,neck+0.079*Y,0.087,0.082,BLACK)
   mount Head(WHITE) at transform(neck+vec3(0.0,0.14,-0.053),axis_angle(Z,-0.36*roll),vec3(1.0))
 }
 for j in 0..2{
   let d=f32(2*j-1)
   let palm=vec3(d*0.382,0.93,-0.545)
   let elbow=vec3(d*0.328-0.118*roll,0.878+0.025*fast,-0.187-0.12*fast)
   let shoulder=hip+bend*vec3(0.183*d,0.426,0.0)
   let knee=vec3(0.301*d,0.486,-0.128)
   let ankle=vec3(0.359*d,0.281,0.346)
   if !hide{
     mount Leg(hip+X*(0.107*d),knee,0.121,0.112,#20232c)
     mount Leg(knee,ankle,0.083,0.09,BLACK)
     mount Pad(knee,vec3(0.084,0.102,0.093),NO_ROTATION,#2b333b)
     mount Pad(vec3(0.359*d,0.263,0.269),vec3(0.078,0.069,0.154),NO_ROTATION,BLACK)
     mount Leg(shoulder,elbow,0.084,0.086,#202633)
     mount Pad(shoulder,vec3(0.082,0.084,0.092),bend,col)
   }
   mount Leg(elbow,palm,0.067,0.067,BLACK)
   mount Pad(elbow,vec3(0.065,0.069,0.067),bend,BLACK)
   mount Pad(mix(elbow,palm,0.75),vec3(0.065,0.038,0.066),rotation_between(Y,normalize(palm-elbow)),col)
   mount Pad(palm,vec3(0.068,0.064,0.084),axis_angle(X,0.36),BLACK)
   mount Pad(palm+0.053*Y,vec3(0.053,0.021,0.048),axis_angle(X,0.21),col)
   for k in 0..4{
     mount Pad(palm+vec3(d*(0.027*f32(k)-0.043),0.013,-0.048),vec3(0.016,0.041,0.043),axis_angle(X,0.58),#1f2931)
   }
 }
}
