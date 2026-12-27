use fx from "effects.wl"
// Optional, moored test geometry only. All wood comes from the same finish
// as the pier. Local +Z points at the bow, Y=0 is the nominal waterline.
use g from "std/form"
use n from "std/noise"
use mat from "../matter/surface.wl"
use cmp from "compare.wl"
use maps from "../shared/surfaces.wl"
const Y:vec3=vec3(0.0,1.0,0.0)
const Z:vec3=vec3(0.0,0.0,1.0)
const X:vec3=vec3(1.0,0.0,0.0)
fn width(u:f32)->f32{return 0.614-0.39*u*u-0.165*u*u*u}
fn sheer(u:f32)->f32{return 0.369+0.185*u*u+0.105*u*u*u}
fn rail(u:f32,v:f32,side:f32)->vec3{
  let x=width(u)*(0.62+0.38*v)+0.031*v*(1.0-v)
  let y=mix(-0.11+0.16*u*u,sheer(u),v)
  return vec3(x*side,y,1.87*u)
}
fn loft(v0:f32,v1:f32,offset:f32,depth:f32){
 for j in 0..2{
  let d=f32(j)*2.0-1.0
  for i in 0..49{
   let u=f32(i)/24.0-1.0
   let lo=rail(u,v0,d)+X*(offset*d)
   let hi=rail(u,v1,d)+X*(offset*d)
   let thick=X*(depth*d)
   let b=vert_full(lo,vec3(0.0),vec2(0.0,lo.z))
   vert_full(hi,vec3(0.0),vec2(length(hi-lo),hi.z))
   vert_full(hi-thick,vec3(0.0),vec2(length(hi-lo)+depth,hi.z))
   vert_full(lo-thick,vec3(0.0),vec2(2.0*length(hi-lo)+depth,lo.z))
   if i>0{g.bridge(b-4,b,4,true,j==0)}
   if i==0{g.cap(b,4,j==1)}
   if i==48{g.cap(b,4,j==0)}
  }
 }
}
mesh Plank[5](i){
  let v=f32(i)*0.2
  loft(v,v+0.2,0.003*f32(i),0.031)
  loft(v,v+0.016,0.008+0.003*f32(i),0.011)
}
mesh Cap{loft(0.946,1.025,0.035,0.091)}
mesh Trim{loft(0.825,0.86,0.021,0.049)}
mesh Seat[3](i){
  let u=f32(i-1)*0.59
  // Follow the taper so the forward thwart cannot poke through the hull.
  for j in 0..6{
    let z=u*1.87+(f32(j)/5.0-0.5)*0.264
    let t=z/1.87
    let level=(0.289+0.11-0.16*t*t)/(sheer(t)+0.11-0.16*t*t)
    let h=rail(t,level,1.0).x-0.012
    let b=g.section(translate(vec3(0.0,0.289,z)),vec2(h,0.023),0.009,2)
    if j>0{g.bridge(b-12,b,12,true,false)}
    if j==0{g.cap(b,12,true)}
    if j==5{g.cap(b,12,false)}
  }
}
mesh Boards{
 for i in 0..9{
  let x=f32(i-4)*0.106
  var first=0
  for k in 0..33{
   let u=f32(k)/16.0-1.0
   let y=0.115+0.059*u*u*u*u
   let level=clamp((y+0.11-0.16*u*u)/(sheer(u)+0.11-0.16*u*u),0.0,1.0)
   let w=max(0.028,rail(u,level,1.0).x-0.015)/0.476
   let r=vec3(0.052*w,0.0,0.0)
   let a=vec3(x*w,y,u*1.87)
   let b=vert(a-r)
   vert(a+r)
   vert(a+r-Y*0.042)
   vert(a-r-Y*0.042)
   if k>0{g.bridge(first,b,4,true,true)}
   first=b
  }
 }
}
mesh Ends{
 for i in 0..2{
  let u=f32(i*2-1)
  for k in 0..5{
   let v=f32(k)*0.2
   let a=rail(u,v,-1.0)
   let b=rail(u,v,1.0)
   let c=rail(u,v+0.2,1.0)
   let d=rail(u,v+0.2,-1.0)
   let j=vert(a)
   vert(b);vert(c);vert(d)
   vert(a-Z*0.032);vert(b-Z*0.032);vert(c-Z*0.032);vert(d-Z*0.032)
   g.bridge(j,j+4,4,true,true);g.cap(j,4,false);g.cap(j+4,4,true)
  }
 }
 for j in 0..2{
  let d=f32(j)*2.0-1.0
  for i in 0..9{
   let u=f32(i-4)*0.208
   let a=rail(u,0.22,d)-X*(0.043*d)
   let b=rail(u,0.97,d)-X*(0.045*d)
   g.rod(a,b,0.029,0.024,8)
  }
 }
}
mesh Fasteners{
 for j in 0..2{
  let d=f32(j)*2.0-1.0
  for i in 0..9{
   let u=f32(i-4)*0.208
   for k in 0..4{
    let a=rail(u,0.31+0.2*f32(k),d)
    g.rod(a-X*(0.014*d),a+X*(d*(0.009+0.003*f32(k))),0.012,0.009,8)
   }
  }
 }
}
mesh Paddle{
  g.rod(Z*(-1.04),Z*0.69,0.022,0.028,14)
  g.rod(Z*(-1.07),Z*(-0.981),0.032,0.03,16)
  for j in 0..15{
    let t=f32(j)/14.0
    let z=0.56+t*0.62
    let w=0.024+0.071*smoothstep(0.0,0.46,t)-0.016*smoothstep(0.74,1.0,t)
    let b=g.ellipse(translate(Z*z),vec2(w,0.022-t*0.013),16)
    if j>0{g.bridge(b-16,b,16,true,false)}
    if j==0{g.cap(b,16,true)}
    if j==14{g.cap(b,16,false)}
  }
}
mesh Cord{
 for j in 0..7{
  let v=f32(j)
  let size=0.059+v*0.013
  g.loopTube(vec3(0.004*cos(v),0.33,0.0),X*(size*1.29),Z*(size*0.84),0.0074,0.0006)
 }
}
mesh Wrap{
 for j in 0..5{
  let a=0.32+f32(j)*0.012
  g.loopTube(vec3(0.0,0.0,a),X*0.03,Y*0.03,0.0062,0.0003)
 }
}
material Fibres two_sided{
 surface(f){
   let p=f.local
   let axis=floor(f.tint.w)
   let seed=fract(f.tint.w)
   var q=f.uv
   if axis==1.0{q=vec2(p.z+p.y*0.92,p.x)}
   if axis==2.0{q=vec2(p.x+p.y*0.82,p.z)}
   // Reference uses the existing coated finish on this new surface chart.
   let uv=q+vec2(seed,seed*3.7)
   let before=maps.wood(f,uv,f.tint.xyz)
   let stain=n.value2(uv*vec2(31.0,6.1))
   let h=f.world.y+0.043*(stain-0.45)
   let soak=1.0-smoothstep(0.03,0.24,h)
   let splash=1.0-smoothstep(-0.01,0.072,h)
   let rain=cmp.rain*saturate(f.normal.y)
   let wet=saturate(soak+cmp.absorbed*saturate(f.normal.y)*0.93)
   let film=saturate(splash*0.85+rain*rain*0.49*smoothstep(0.39,0.81,stain))
   var s=mat.fiber(f,uv,f.tint.xyz,0.68,wet,film)
   s.ao*=0.67+0.33*smoothstep(0.04,0.4,p.y)
   if cmp.old(f){return before}
   if fx.tune.w!=0.0{return fx.probe(s)}
   return fx.dusting(f,s,f.normal.y*0.9)
 }
}
material Dark{surface(f){return Surface{normal:f.normal,albedo:#38251a,metal:0.78,rough:0.63}}}
material Hemp{surface(f){return Surface{normal:f.normal,albedo:#c8a473*(0.69+0.55*n.value3(f.local*190.0)),rough:0.88,sheen:0.24}}}
pub part Hull(testing:bool){
 for i in 0..5{
   place Plank[i] with Fibres tint vec4(mix(#764834,#b28459,n.hash(1+i*17)),0.17*f32(i))
 }
 place Cap with Fibres tint vec4(#d5a56c,0.57)
 place Trim with Fibres tint vec4(#3b2921,0.21)
 place Ends with Fibres tint vec4(#6d432a,1.31)
 place Boards with Fibres tint vec4(#825638,2.19)
 for i in 0..3{if !testing || i!=1{place Seat[i] with Fibres tint vec4(#be8b59,1.04+0.15*f32(i))}}
 place Fasteners with Dark
 place Cord with Hemp at translate(vec3(-0.125,0.0,1.104))
 if !testing{
 let a=transform(vec3(0.153,0.344,0.024),yaw(-0.165),vec3(1.0))
 place Wrap with Hemp at a
 place Paddle with Fibres at a tint vec4(#d69d5c,2.37)
 }
}
// The two halves share a serrated end until the centre fibres fail.
mesh Half[2](i){ displaced(0.41,0.001)
 let signX=f32(i)*2.0-1.0
 for j in 0..12{
  let z=(f32(j)/11.0-0.5)*0.208
  let crack=(n.hash(91+j)-0.5)*0.086
  for k in 0..20{
   let u=f32(k)/19.0
   let x=mix(0.554*signX,crack,u)
   let v=vert(vec3(x,0.301,z))
   vert(vec3(x,0.287,z))
   if k>0 && j>0{
    if i==0{quad(v-42,v-2,v,v-40);quad(v-41,v-39,v+1,v-1)}
    else{quad(v-42,v-40,v,v-2);quad(v-41,v-1,v+1,v-39)}
   }
   if j>0 && (k==0 || k==19){quad(v-40,v-39,v+1,v)}
   if k>0 && (j==0 || j==11){quad(v-2,v-1,v+1,v)}
  }
 }
}
material Thwart two_sided{
 displace(v){
  let u=saturate(1.0-abs(v.local.x)/0.554)
  let drop=min(0.163,fx.stress.x)*mix(u*(1.5-0.5*u*u),u,fx.stress.z)
  let signX=v.tint.w
  let opening=fx.stress.z*0.094*smoothstep(0.013,0.24,fx.stress.x)
  return vec3(signX*opening*u,-drop+fx.stress.w*0.03*u,0.0)
 }
 surface(f){
  let uv=f.local.zx+vec2(f.local.y,0.0)
  let facing=if dot(f.view,f.normal)<0.0{-f.normal}else{f.normal}
  var s=mat.fiber(f,uv,#ab7744,0.34,cmp.absorbed,cmp.rain*0.28)
  let rip=abs(f.local.x-0.028*(n.value2(uv*18.0)-0.5))
  let end=1.0-smoothstep(0.012,0.05,abs(f.local.x))
  s.normal=normalize(facing*1.6+s.normal*0.74)
  s.albedo=mix(s.albedo,#dfad69,fx.stress.z*end*0.77)*(1.0-fx.stress.y*(1.0-smoothstep(0.001,0.009,rip))*0.9)
  return s
 }
}
mesh Slug {g.rod(vec3(0.0),Y,1.0,1.0,48)}
material Cast {
 surface(f){
  let grit=n.value3(f.local*38.0)
  let r=length(f.local.xz)
  let groove=1.0-smoothstep(0.011,0.036,abs(r-0.84))
  let casting=0.36+0.6*smoothstep(0.08,0.13,r)-groove*0.49
  return Surface{normal:f.normal,albedo:#414348*casting*(0.67+grit*0.68),metal:0.55,rough:0.61,height:0.0004*grit-0.00075*groove}
 }
}
pub part Load(force:f32,drop:f32,slide:f32){
 for i in 0..2{place Half[i] with Thwart tint vec4(1.0,1.0,1.0,f32(i)*2.0-1.0)}
 if force>0.5{
  let volume=force/(9.81*7870.0)
  let h=volume/(PI*0.215*0.215)
  for j in 0..5{
   let y=0.301-drop+f32(j)*h*0.2+0.021*slide
   place Slug with Cast at transform(vec3(0.052*slide,y,slide*(0.514+0.027*f32(j))),NO_ROTATION,vec3(0.215,h*0.19,0.215))
  }
 }
}
