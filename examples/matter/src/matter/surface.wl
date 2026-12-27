// Components take a surface chart or metric coordinates. No object IDs,
// object dimensions, scene coordinates, comparison modes or camera presets.
use c from "constants.wl"
use finish from "std/finish"
use n from "std/noise"
material FiberBase from "木纤维"
material EndBase from "端木"
material BarkBase from "树皮"
material TissueBase from "叶肉"
texture Cluster from "cluster.png" linear mipmap clamp
texture Fibers from "../../../shared/maps/grain-base.png" normal_dx "../../../shared/maps/grain-normal.png" orm "../../../shared/maps/grain-orm.png"

pub fn raw(f:Fragment,q:vec2,k:f32)->Surface{return sample_pbr(Fibers,f,q,k)}

/// Free water is optically independent of moisture inside a porous material.
pub fn water(base:Surface,coverage:f32,breakup:f32)->Surface{
  let wet=saturate(coverage)
  let r=mix(c.W.x,c.W.y,saturate(breakup))
  return finish.film(base,wet,r,vec3(0.98,0.994,1.0),wet*0.56)
}
fn solid(m:vec4,coeff:vec4,norm:vec3,col:vec3,width:f32)->Surface{
  return Surface{normal:norm,albedo:col,ior:coeff.z,metal:coeff.y,rough:clamp(coeff.x+(width-0.5)*(m.y-m.x),m.x,m.y)}
}
// Scene-level overrides are independent of mesh names. All lengths are metres.
uniform hue:vec4=vec4(0.0)
uniform finishOpt:vec4=vec4(0.0)
uniform structure:vec4=vec4(0.0)
pub fn configure(rgb:vec4,opt:vec4,detail:vec4){
 hue=rgb;finishOpt=opt;structure=detail
}
fn tintWood(pigment:vec3)->vec3{
 let tint=clamp(pigment/FiberBase_spec.base.xyz,vec3(0.23),vec3(2.0))
 return mix(pigment,hue.xyz*mix(vec3(1.0),tint,0.43),hue.w)
}
fn finishWood(base:Surface)->Surface{
 var s=base
 s.clearcoat=finishOpt.y*hue.w
 s.coat_rough=mix(0.22,finishOpt.z,hue.w)
 s.rough=clamp(s.rough+(finishOpt.x-FiberBase_spec.opt.x)*hue.w,0.06,1.0)
 s.ior=mix(s.ior,structure.z,hue.w)
 return s
}
/// LF. U across fibres, V along them. Lengths in metres.
pub fn fiber(f:Fragment,uv:vec2,pigment:vec3,wear:f32,wet:f32,coverage:f32)->Surface{
  let age=saturate(wear+structure.x*(1.0-wear))
  let absorb=saturate(wet)
  let m=sample_pbr(Fibers,f,uv*mix(1.0,FiberBase_spec.opt.w/max(0.012,structure.y),hue.w)*vec2(1.34,0.82),0.86+0.35*age)
  let long=n.value2(uv*vec2(49.0,2.7))
  let pore=n.value2(uv*vec2(319.0,12.0))
  let fine=1.0-smoothstep(0.0017,0.013,f.pixelSpan)
  let tone=clamp(m.albedo/vec3(0.15,0.129,0.10),vec3(0.09),vec3(2.55))
  let bleach=age*smoothstep(0.19,0.89,long)
  let dye=tintWood(pigment)
  let color=mix(dye,dot(dye,vec3(0.31,0.57,0.12))*vec3(1.32,1.17,0.99),0.67*bleach)
  let light=(0.77+long*0.46+fine*(pore-0.5)*0.19)*(1.0-absorb*0.49)
  var s=solid(c.LF,FiberBase_spec.opt,m.normal,color*tone*light,0.12+0.46*m.rough+0.29*age+0.18*(long-0.5)-0.17*absorb)
  s.ao=saturate(m.ao*(0.94+0.06*long))
  s.height=(pore-0.5)*0.00043*fine
  s.grain=uv.y
  s.anisotropy=mix(FiberBase_spec.lobe.x,finishOpt.w,hue.w)
  return water(finishWood(s),coverage,0.22+long*0.67)
}
/// EC. Radial chart with growth bands, pores and heart checks.
pub fn section(f:Fragment,p:vec2,pigment:vec3,wet:f32,coverage:f32)->Surface{
  let r=length(p)+n.value2(p*71.0)*0.0014
  let w=1.0-smoothstep(0.0014,0.006,f.pixelSpan)
  let ring=w*pow(0.5+0.5*sin(r*836.0+0.61*sin(r*65.0)),2.0)
  let fleck=n.value2(p*189.0)
  let a=atan2(p.y,p.x)
  let crack=(1.0-smoothstep(0.008,0.068,abs(sin(2.0*a+r*1.7))))*smoothstep(0.027,0.067,r)
  var s=solid(c.EC,EndBase_spec.opt,f.normal,tintWood(pigment)*(0.91+0.23*fleck-0.35*ring-0.56*crack)*(1.0-0.41*saturate(wet)),fleck)
  s.height=w*(0.000085*fleck-0.000091*ring-0.00054*crack)
  return water(finishWood(s),coverage,0.82)
}
/// CK. Long axis Y. Three-dimensional coordinates avoid a wrap seam.
pub fn cork(f:Fragment,p:vec3,pigment:vec3,wet:f32,coverage:f32)->Surface{
  let warp=n.value3(p*vec3(18.0,7.6,18.0))
  let low=n.value3(p*vec3(47.0,6.5,47.0)+vec3(warp*1.32))
  let ridge=n.value3(p*vec3(112.0,22.0,112.0)+vec3(low*1.9))
  let grit=n.value3(p*357.0)
  let fissure=1.0-smoothstep(0.012,0.105,abs(low+0.19*ridge-0.61))
  let fine=1.0-smoothstep(0.002,0.016,f.pixelSpan)
  let relief=(ridge-0.5)*fine-0.83*fissure+0.25*fine*(grit-0.5)
  var s=solid(c.CK,BarkBase_spec.opt,f.normal,pigment*(0.66+0.77*warp+0.55*relief)*(1.0-0.44*saturate(wet)),0.2+0.67*ridge)
  s.height=0.0029*relief+0.0014*low
  s.ao=1.0-0.53*fissure
  return water(s,coverage,0.98)
}
/// CT. Normalized chart along a leaflet with signed distance across its rib.
pub fn sampleCluster(uv:vec2)->vec3{return sample2d(Cluster,vec2(uv.x,0.5+0.5*uv.y)).xyz}
pub fn tissue(f:Fragment,uv:vec2,pigment:vec3,density:f32,coverage:f32,pattern:vec3)->Surface{
  let side=abs(uv.y)
  let fine=1.0-smoothstep(0.003,0.031,f.pixelSpan)
  let cell=n.value2(uv*vec2(14.0,2.4))
  let tip=smoothstep(0.14,1.0,side)
  let vein=0.5+0.5*sin(uv.x*124.0-side*29.0+cell*4.7)
  let rib=1.0-smoothstep(0.01,0.09,side)
  let facing=if dot(f.view,f.normal)<0.0{-f.normal}else{f.normal}
  let variation=n.value3(f.local*vec3(71.0,81.0,53.0))
  let normal=normalize(facing+vec3(0.42*(variation-0.5),0.65+0.3*cell,0.49*(cell-0.4)))
  let back=mix(vec3(0.56,0.69,0.61),vec3(1.49,1.34,0.89),tip)
  var s=solid(c.CT,TissueBase_spec.opt,normal,pigment*back*(0.92+0.59*cell+fine*(0.22*vein+0.6*variation-0.48-0.47*rib)),0.41+0.49*cell)
  let amount=saturate(pattern.x*(1.23+0.24*cell-0.39*fine))
  let channel=pattern.yz/max(0.012,pattern.x)
  let detail=0.56+channel.x*1.08
  s.albedo=mix(s.albedo*detail,#64391f,channel.y*0.89)
  s.opacity=amount
  s.scatter=vec3(0.32,0.67,0.18)
  s.ao=saturate(0.96-0.5*density+0.08*side)
  s.height=fine*(0.00011*vein+0.00063*rib)
  return water(s,coverage,0.59)
}
