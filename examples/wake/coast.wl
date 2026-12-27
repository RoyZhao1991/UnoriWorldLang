use maps from "../shared/surfaces.wl"
use c from "course.wl"
use path from "std/route"
use m from "std/form"
use s from "../shared/shapes.wl"
use n from "std/noise"
const Y:vec3=vec3(0.0,1.0,0.0)
mesh Gate{
 s.cylinder(-0.41*Y,0.47,0.59,0.68,24)
 s.cylinder(0.27*Y,0.59,0.358,0.19,24)
 s.cylinder(0.46*Y,0.358,0.276,2.72,24)
 s.cylinder(3.18*Y,0.276,0.149,0.099,24)
 s.cylinder(3.279*Y,0.092,0.08,0.15,14)
}
material Marker{
 surface(f){
   let y=f.local.y
   let low=y<0.365 || (y>2.71 && y<2.95)
   let band=abs(y-0.93)<0.11 || abs(y-2.34)<0.112 || abs(y-1.2)<0.044
   let arrow=abs(abs(y-1.774)+f.local.x*f.tint.w*0.9-0.29)<0.107
   let stripe=band || (arrow && y>1.12 && y<2.43) || y>3.27
   let paint=if low{#0c1c28}else if stripe{#fffcec}else{f.tint.xyz}
   return Surface{albedo:paint,normal:f.normal,rough:0.35,glow:paint*(if y>3.27{4.6}else{0.37})}
 }
}
mesh Float{
 s.cylinder(-0.23*Y,0.17,0.246,0.39,12)
 s.cylinder(0.16*Y,0.246,0.135,0.13,12)
}
material Finish{
 surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz,metal:f.tint.w,rough:0.39}}
}
mesh Line{
 for j in 0..2{
  let x=f32(2*j-1)*13.5
  s.cylinder(vec3(x,-0.6,0.0),1.38,1.23,1.45,16)
  for k in 0..2{
   let z=f32(2*k-1)*0.37
   m.box(vec3(x,3.79,z),vec3(0.27,3.32,0.15),NO_ROTATION)
   m.rod(vec3(x,3.91,z),vec3(x*0.76,6.39,z),0.105,0.105,8)
  }
 }
 m.box(vec3(0.0,6.75,0.0),vec3(13.81,0.58,0.54),NO_ROTATION)
}
material Check{
 surface(f){
   let check=fract(floor(f.local.x*3.44)*0.5+floor((f.local.y-6.17)*3.44)*0.5)
   let col=if f.local.y<1.2 || abs(f.local.x)>10.58{#fb4705}else if check>0.1{#fffcdb}else{#111821}
   return Surface{normal:f.normal,albedo:col,rough:0.37,glow:col*0.136}
 }
}
mesh Span{
 m.box(Y*9.0,vec3(65.0,0.57,3.44),NO_ROTATION)
 for j in 0..2{
   let d=f32(j*2-1)
   let x=d*23.0
   m.box(vec3(x,0.4,0.0),vec3(2.36,1.3,5.42),NO_ROTATION)
   for k in 0..2{
     let z=f32(k*2-1)*3.68
     m.box(vec3(x,13.06,z),vec3(0.76,12.4,0.68),NO_ROTATION)
     m.box(vec3(0.0,10.3,z),vec3(65.0,0.088,0.1),NO_ROTATION)
     for a in 0..31{m.box(vec3(f32(a)*2.1*d,9.81,z),vec3(0.052,0.55,0.04),NO_ROTATION)}
     for a in 0..7{
       let t=f32(a)
       let top=vec3(x,24.97-t*0.78,z)
       m.rod(top,vec3(x-d*(21.8-2.6*t),9.3,z),0.053,0.053,6)
       m.rod(top,vec3(x+d*(29.8-3.8*t),9.3,z),0.053,0.053,6)
     }
   }
   m.box(vec3(x,22.9,0.0),vec3(0.72,0.55,3.8),NO_ROTATION)
 }
}
material Steel{
 surface(f){
    let col=if f.local.y<2.0{#484343}else if abs(abs(f.local.x)-23.0)<0.9 || abs(f.local.y-9.0)<0.6{#983017}else{#e2dfd1}
    return Surface{normal:f.normal,albedo:col,rough:0.42,metal:0.2}
 }
}
mesh Beacon{
 s.cylinder(-Y*2.7,2.7,1.53,13.7,24)
 s.cylinder(Y*10.66,1.55,2.07,0.54,24)
 s.cylinder(Y*11.2,1.24,1.24,1.98,20)
 s.cylinder(Y*13.18,1.65,0.31,1.03,24)
 s.cylinder(Y*14.2,0.09,0.029,1.17,8)
 for j in 0..16{
  let t=f32(j)*0.3927
  let p=vec3(cos(t)*1.98,11.2,sin(t)*1.98)
  s.cylinder(p,0.045,0.045,0.84,6)
  m.rod(p+0.83*Y,vec3(cos(t+0.3927)*1.98,12.03,sin(t+0.3927)*1.98),0.039,0.039,6)
 }
}
material Tower{
 surface(f){
   let h=f.local.y
   let lit=h>11.35 && h<13.05 && length(f.local.xz)<1.27
   let col=if h>10.64{#22292d}else if fract(h/5.6)>0.62{#d62c0b}else{#fffbeb}
   return Surface{normal:f.normal,albedo:col,rough:0.46,glow:if lit{vec3(9.7,5.36,1.4)}else{vec3(0.0)}}
 }
}
mesh Fir[4](seed){
 s.cylinder(vec3(0.0,-1.28,0.0),0.065,0.007,4.5,6)
 for j in 0..66{
  let t=f32(j)*0.01515
  let h=t*3.26
  let a=f32(j)*2.39996+f32(seed)
  let r=(0.06+0.87*(1.0-t))*(0.64+0.63*n.hash(j+seed*21))
  let f=vec3(cos(a),0.0,sin(a))*r
  let e=vec3(-sin(a),0.0,cos(a))*r
  let base=Y*(0.84+h)
  let k=vert(base+Y*(0.13+r*0.31))
  for v in 0..9{
    let fraction=f32(v)*0.125
    let sp=if v%2==0{0.78+0.31*n.hash(v+j*100+seed)}else{0.4+0.3*n.hash(v*987+j)}
    let l=sin(fraction*PI)*sp
    vert(base+e*(fraction-0.5)*(0.63+0.56*sp)+f*l-Y*r*(0.11+0.33*sp+0.13*n.hash(v+seed+j*91)))
  }
  for u in 1..9{tri(k,k+u,k+u+1)}
 }
}
material Needles two_sided{
  surface(f){
    let a=n.value3(f.world*7.1)
    let tint=f.tint.xyz*mix(0.45,1.91,a)*mix(0.63,1.34,n.value3(f.world*27.3))
    let normal=normalize(vec3(0.0,1.3,0.0)+f.normal)
    return Surface{albedo:tint,normal:normal,rough:0.81,ao:0.57+0.36*saturate(f.local.y*0.31)}
  }
}
mesh Shale[3](k){s.ball(vec3(0.0),1.0,28,0.49,f32(k)*1.67+1.5)}
material Granite{
 surface(f){
  let p=f.world
  let q=vec2(p.x+0.7*p.z,p.y*2.8+0.28*p.z)
  var bed=maps.mineral(f,p.xz*0.47+vec2(0.26,0.39)*p.y,1.21)
  let a=n.fbm3(p*0.43,4)
  let grain=n.fbm2(q*1.36+vec2(1.5*a),3)
  let slope=normalize(bed.normal+vec3(grain-0.51,0.37-a,a-0.48)*1.05)
  let wet=smoothstep(0.01,0.81,p.y+grain*0.25)
  let pigment=mix(#242324,#b19a79,smoothstep(0.25,0.85,grain+a*0.39))
  let col=mix(pigment,#25351c,smoothstep(0.26,0.86,slope.y)*smoothstep(0.35,0.66,a))
  return Surface{albedo:col*(0.29+0.53*wet)*bed.ao*(bed.rough+0.31),normal:slope,rough:0.21+0.67*wet}
 }
}
pub part Coast(){
 for i in 0..c.N{
   let f=c.at(f32(i))
   let mid=c.lane(i)
   let w=c.width(i)
   for j in 0..2{
    let d=f32(2*j-1)
    if i!=0{
     place Gate with Marker at path.pose(f,mid+w*d,0.0) tint vec4(if j==0{#ff3e04}else{#d7fe05},-d)
    }
    for t in 1..6{
     let g=c.at(f32(i)+f32(t)/6.0)
     place Float with Finish at path.pose(g,12.28*d,0.0) tint vec4(if t%2==1{#ff4c06}else{#fff3d1},0.07)
    }
   }
 }
 place Line with Check at path.pose(c.at(0.0),0.0,0.0)
 place Span with Steel at path.pose(c.at(1.84),0.0,0.0)
 for j in 0..2{
   let t=if j==0{0.94}else{8.16}
   let a=c.at(t)
   place Shale[0] with Granite at transform(path.point(a,-23.0,0.1),NO_ROTATION,vec3(8.0,3.79,8.4))
   place Beacon with Tower at path.pose(a,-22.0,3.48)
 }
 for j in 0..3{
  let u=if j==0{4.63}else if j==1{7.46}else{13.75}
  let a=c.at(u)
  let d=if j==1{1.0}else{-1.0}
  let color=if j==1{#0c74a1}else{#ff3b0b}
  place Jetty with Club at path.pose(a,d*16.01,0.0) tint vec4(color,1.0)
  for i in 0..8{
    let f=c.at(u+(f32(i)-3.5)*0.117)
    place Pennant with Fabric at path.pose(f,d*13.21,0.0) tint vec4(color,1.0)
  }
 }
 for j in 0..2{
  let d=f32(2*j-1)
  for i in 0..62{
   let id=i+j*718
   let a=c.at(c.LOOP*(f32(i)+0.25*n.hash(id+419))/62.0)
   let rad=11.52+10.3*n.hash(id+89)
   let side=d*(rad*1.15+20.3+6.3*n.hash(id+81))
   let h=3.0+10.7*n.hash(id+712)
   let foot=path.point(a,side,-1.5)
   place Shale[i%3] with Granite at transform(foot,yaw(f32(i)),vec3(rad,h,rad))
   for k in 0..7{
    let r=id*61+k
    let sc=1.23+n.hash(r+91)*2.48
    let t=f32(k)*2.4+f32(id)
    let base=foot+vec3(cos(t)*rad*0.69,h*0.54,sin(t)*rad*0.69)
    place Fir[k%4] with Needles at transform(base,yaw(f32(r)),vec3(sc)) tint vec4(mix(#0c1714,#43542c,n.hash(r)),1.0)
   }
   for k in 0..2{
    let r=id*217+k
    let size=0.78+4.75*n.hash(r+7)
    let near=path.point(a,d*(18.9+size+3.1*n.hash(id)),0.02)
    place Shale[k] with Granite at transform(near,yaw(f32(r)),vec3(size,size*0.59,size*1.26))
   }
  }
 }
}
// Floating race station with timber decking, glass bridge, antenna and safety rails.
mesh Jetty{
 m.box(Y*0.18,vec3(2.23,0.206,9.0),NO_ROTATION)
 for i in 0..9{
  let z=f32(i)*2.16-8.64
  for j in 0..2{
    let x=f32(2*j-1)*1.98
    s.cylinder(vec3(x,-1.38,z),0.15,0.143,2.14,8)
    s.cylinder(vec3(x,0.73,z),0.164,0.154,0.078,8)
    m.loopTube(vec3(sign(x)*2.26,0.23,z),Y*0.299,vec3(0.0,0.0,0.291),0.089,0.008)
  }
 }
 m.box(Y*1.49,vec3(1.66,1.45,4.4),NO_ROTATION)
 m.box(Y*2.91,vec3(2.09,0.097,4.8),NO_ROTATION)
 m.box(Y*3.86,vec3(1.55,0.864,3.36),NO_ROTATION)
 m.box(Y*4.79,vec3(2.19,0.115,3.94),NO_ROTATION)
 s.cylinder(Y*4.78,0.085,0.029,3.86,8)
 m.rod(vec3(0.0,7.48,1.2),vec3(0.0,7.48,-1.2),0.038,0.038,7)
 for i in 0..2{
  let d=f32(i*2-1)
  for j in 0..7{
    let z=f32(j)-3.0
    m.rod(vec3(d*1.58,3.0,z),vec3(d*1.58,4.73,z),0.058,0.058,6)
  }
  m.rod(vec3(d*1.96,3.59,-4.65),vec3(d*1.96,3.59,4.65),0.027,0.027,6)
  for j in 0..9{
   let z=f32(j)*1.15-4.6
   m.rod(vec3(d*1.96,2.94,z),vec3(d*1.96,3.59,z),0.026,0.026,6)
  }
 }
}
material Club{
 surface(f){
   let p=f.local
   let dark=p.y<0.23 || (p.y<0.54 && abs(p.x)>2.22)
   let glass=(p.y>3.34 && p.y<4.54 && abs(p.x)<1.57 && abs(p.z)<3.37) || (p.y>0.94 && p.y<2.42 && fract(p.z*0.91)>0.17 && abs(p.x)<1.69)
   let trim=abs(p.y-2.93)<0.19 || abs(p.y-4.8)<0.155 || (p.y>0.49 && p.y<0.85)
   let paint=if glass{#1d414d}else if dark{#14202a}else if trim{f.tint.xyz}else{#fcf3da}
   return Surface{normal:f.normal,albedo:paint,rough:if glass{0.092}else{0.51},metal:if glass{0.78}else{0.09},clearcoat:if glass{0.8}else{0.0}}
 }
}
mesh Pennant{
 s.cylinder(-0.51*Y,0.34,0.31,0.84,12)
 s.cylinder(0.28*Y,0.043,0.033,4.86,8)
 for j in 0..14{
   let v=f32(j)/13.0
   for i in 0..4{
    let u=f32(i)/3.0
    let k=vert(vec3(0.06+u*(0.89-0.71*v*v),1.54+3.62*v-0.21*u,0.14*u*sin(v*9.6)))
    if j>0 && i>0{quad(k-5,k-4,k,k-1)}
   }
 }
}
material Fabric two_sided{
 surface(f){
   let p=f.local
   let stripe=fract(p.y*1.57-p.x*1.27)<0.34
   let col=if p.y<1.25 || p.x<0.055{#202d3b}else if p.y>2.28 && p.y<3.86{f.tint.xyz}else if stripe{#f6f9f1}else{#142230}
   return Surface{albedo:col,normal:f.normal,rough:0.59,glow:col*0.12}
 }
}
