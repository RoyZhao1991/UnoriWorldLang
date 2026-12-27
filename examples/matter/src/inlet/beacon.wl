// Ribbed optic and pressure-formed copper cage, in local metres.
use cmp from "compare.wl"
use fx from "effects.wl"
use g from "std/form"
use m from "std/matter"
use n from "std/noise"
use kit from "std/stock"
use shape from "../../../shared/shapes.wl"
pub const POINT:vec3=vec3(1.96,0.46,3.92)
const Y:vec3=vec3(0.0,1.0,0.0)
const X:vec3=vec3(1.0,0.0,0.0)
const Z:vec3=vec3(0.0,0.0,1.0)
material Sheet from "拉丝铜"
material Crystal from "玻璃"
material Wick from "蜡"
mesh Jacket{
 shape.cylinder(vec3(0.0),0.175,0.172,0.037,72)
 shape.cylinder(Y*0.037,0.153,0.112,0.087,72)
 shape.cylinder(Y*0.119,0.143,0.146,0.019,72)
 shape.cylinder(Y*0.485,0.154,0.155,0.023,72)
 shape.cylinder(Y*0.509,0.169,0.092,0.058,72)
 shape.cylinder(Y*0.567,0.061,0.057,0.059,54)
 shape.cylinder(Y*0.626,0.084,0.056,0.016,54)
 for i in 0..8{
   let a=f32(i)*TAU/8.0+0.28
   let side=vec3(cos(a),0.0,sin(a))
   let p=side*0.141
   g.rod(p+Y*0.129,p+Y*0.493,0.0064,0.0053,10)
   g.rod(side*0.169+Y*0.501,side*0.094+Y*0.564,0.0032,0.0032,8)
   shape.ball(p+Y*0.14,0.011,10,0.0,0.0)
 }
 for j in 0..2{
   let p=X*(f32(j)*0.322-0.161)+Y*0.489
   g.rod(p,p+Y*0.13,0.009,0.009,10)
 }
 for j in 0..23{
   let a=f32(j)*PI/23.0
   let b=f32(j+1)*PI/23.0
   let q=Y*0.618
   g.rod(q+vec3(0.161*cos(a),0.143*sin(a),0.0),q+vec3(0.161*cos(b),0.143*sin(b),0.0),0.0064,0.0064,10)
 }
}
mesh Rings{
 for j in 0..5{
   let y=0.148+0.082*f32(j)
   g.loopTube(Y*y,X*0.137,Z*0.137,0.0032,0.00042)
 }
}
mesh Prism{
 for j in 0..72{
   let y=f32(j)/71.0
   let r=0.119+0.01*sin(y*PI)+0.0037*sin(y*TAU*9.0)
   let b=shape.ring(Y*(0.13+0.357*y),r,72)
   if j>0{shape.bridge(b-72,b,72)}
 }
}
mesh Candle {shape.cylinder(Y*0.14,0.065,0.061,0.166,40)}
mesh Tongue {shape.ball(vec3(0.0),1.0,28,0.0,0.0)}
pub uniform vbase:vec4=vec4(0.0)
pub uniform vopt:vec4=vec4(0.0)
pub uniform vlobe:vec4=vec4(0.0)
pub uniform vfinish:vec4=vec4(0.0)
pub uniform voxide:vec4=vec4(0.0)
pub uniform vbulk:vec4=vec4(0.0)
pub uniform vdamage:vec4=vec4(0.0)
pub uniform vliquid:vec4=vec4(0.0)
pub uniform vPriorOpt:vec4=vec4(0.0)
pub uniform vPriorLobe:vec4=vec4(0.0)
pub uniform vPriorFinish:vec4=vec4(0.0)
pub uniform route:i32=0
pub uniform keyLight:f32=0.0
// The same cage is a carrier for solids. The transparent part is the receiver
// for optical samples. Read only optical controls from the old candidate.
fn sampleProfile(old:bool)->m.Profile{
 var p=m.Profile{base:vbase,opt:vopt,lobe:vlobe,finish:vfinish,oxide:voxide,bulk:vbulk,damage:vdamage,liquid:vliquid}
 if old{p.opt=vPriorOpt;p.lobe=vPriorLobe;p.finish=vPriorFinish}
 return p
}
material MatteKey {
 surface(f){return Surface{normal:f.normal,glow:vec3(keyLight),albedo:vec3(0.0),unlit:true}}
}
// Drops collect in the film. The local lamp frame is upright in world space.
// Only the water lobe follows the spherical cap. The oxide normal is unchanged.
fn dew(f:Fragment,s:Surface,flux:f32)->Surface{
 if flux<=0.0 || f.pixelSpan>0.003 || f.normal.y< -0.02{return s}
 let radial=normalize(vec3(f.local.x,0.0,f.local.z)+vec3(0.00001,0.0,0.0))
 let arc=vec3(radial.z,0.0,-radial.x)
 let slope=normalize(cross(arc,f.normal)+vec3(0.00001))
 let side=abs(f.normal.y)<0.42
 let p=if side{vec2(atan2(f.local.x,f.local.z)*length(f.local.xz),f.local.y*0.74)}else{f.local.xz}
 let tile=p*62.0
 let ix=i32(floor(tile.x))
 let iy=i32(floor(tile.y))
 let point=fract(tile)-vec2(0.5)+0.42*(vec2(n.hash2(ix,iy),n.hash2(iy,ix+17))-vec2(0.5))
 let size=0.064+0.18*n.hash2(ix+91,iy-12)
 let r=length(point)/size
 let fade=1.0-smoothstep(0.00065,0.0029,f.pixelSpan)
 let weight=(1.0-smoothstep(0.7,1.04,r))*smoothstep(0.32,0.94,flux)*fade
 if weight<=0.0{return s}
 let delta=if side{arc*point.x-slope*point.y*0.74}else{vec3(point.x,0.0,point.y)}
 let bend=delta-dot(delta,f.normal)*f.normal
 var out=s
 out.film_normal=normalize(f.normal+bend*(weight*1.63/size))
 out.film_rough=mix(s.film_rough,0.085,weight)
 out.film_weight=max(s.film_weight,weight)
 return out
}
material Copper {
 surface(f){
  if route==1{return m.shade(f,sampleProfile(cmp.before(f)))}
  var p=Sheet_spec
  let old=cmp.old(f)
  let water=saturate(f.normal.y+0.16)
  let beads=n.value3(f.local*vec3(81.0,27.0,81.0))
  let runoff=if old{water}else{max(water,smoothstep(0.41,0.71,beads)*0.97)}
  p.liquid=vec4(0.0,fx.wetCopper*runoff,p.liquid.zw)
  p.damage=vec4(0.1,fx.patina,0.03,0.32)
  var s=m.shadeVersion(f,p,old)
  if !fx.optics{s.spectrum=0.0}
  if !old{s=dew(f,s,fx.wetCopper)}
  return s
 }
}
material Shell medium layer 1 {
 surface(f){
   if route==2{return m.transmit(f,sampleProfile(cmp.before(f)))}
   let dirt=n.value3(f.local*29.0)
   var s=m.transmit(f,Crystal_spec)
   s.thickness=0.016+0.017*smoothstep(0.22,0.74,dirt)
   s.absorption=vec3(0.84,0.96,1.7)
   s.rough=0.061+dirt*0.082
   if !fx.optics{s.abbe=0.0}
   return s
 }
}
material Tallow{
 surface(f){
  var s=m.shade(f,Wick_spec)
  s.glow=vec3(1.4,0.37,0.07)*fx.candleLight*smoothstep(0.18,0.314,f.local.y)
  if !fx.optics{s.diffusion=vec3(0.0)}
  return s
 }
}
material Ember{surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(13.0,5.6,1.44),unlit:true}}}
pub part Lamp(time:f32,liquid:f32,lit:bool,mask:i32){
 if mask==1{
   place Jacket with MatteKey
   place Rings with MatteKey
 }else{
   place Jacket with Copper
   place Rings with Copper
 }
 if mask==2{place Prism with MatteKey}
 else{place Prism with Shell}
 let change=0.042*liquid
 place Candle with Tallow at transform(Y*change*0.14/0.166,NO_ROTATION,vec3(1.0,1.0-change/0.166,1.0))
 if liquid>0.003{
   place Tongue with Tallow at transform(Y*0.145,NO_ROTATION,vec3(0.067+0.035*liquid,0.015*liquid,0.067+0.035*liquid))
   for j in 0..9{
     let a=f32(j)*TAU/9.0
     let depth=liquid*(0.016+0.09*n.hash(j+19))
     let x=vec3(0.061*cos(a),0.304-change-0.47*depth,0.061*sin(a))
     place Tongue with Tallow at transform(x,NO_ROTATION,vec3(0.005,0.55*depth,0.005))
     place Tongue with Tallow at transform(x-Y*0.48*depth,NO_ROTATION,vec3(0.007))
   }
 }
 if lit{place Tongue with Ember at transform(Y*(0.362-change)+X*(0.007*sin(time*8.7)),NO_ROTATION,vec3(0.019,0.056+0.009*sin(time*9.5),0.019))}
}
