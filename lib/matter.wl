// Coordinate lengths in metres, linear colours. Match engine/src/matter.mjs pack().
use n from "std/noise"
use coating from "std/finish"
pub struct Law {heat:vec4,load:vec4,fire:vec4,optics:vec4}
pub struct Profile {
 base:vec4, opt:vec4, lobe:vec4, finish:vec4,
 oxide:vec4, bulk:vec4, damage:vec4, liquid:vec4
}

// Accumulated exposure (absorbed water, surface water, oxide, wear).
// Steady conditions use exponential relaxation. Time is an exhibition clock.
pub fn advance(p:Profile,h:vec4,rain:f32,exposure:f32,dt:f32)->vec4{
 let t=max(dt,0.0)
 let flux=saturate(rain)
 let pores=p.liquid.z*(1.0-p.finish.x*0.84)
 let target=vec2(flux*min(1.0,pores*2.0),flux*(1.0-pores*0.58))
 let rate=vec2(if target.x>h.x{0.86}else{0.17},if target.y>h.y{1.69}else{0.94})
 let amount=target+(h.xy-target)*exp(-rate*t)
 let speed=max(0.0,exposure)*(1.0-p.finish.x*0.93)
 let growth=vec2(p.oxide.w*p.opt.y*(0.012+0.36*amount.y),(0.09+p.oxide.w)*(0.052+0.026*amount.x))*speed
 let accumulated=vec2(1.0)-(vec2(1.0)-h.zw)*exp(-growth*t)
 return saturate(vec4(amount,accumulated))
}
pub fn exposed(p:Profile,h:vec4)->Profile{
 var x=p
 x.liquid=vec4(vec2(1.0)-(vec2(1.0)-p.liquid.xy)*(vec2(1.0)-h.xy),p.liquid.zw)
 x.damage=vec4(vec2(1.0)-(vec2(1.0)-p.damage.xy)*(vec2(1.0)-h.wz),p.damage.zw)
 return x
}
// Optional coupling. Dry defaults are retained separately in the profile.
pub fn corrosion(p:Profile)->f32{
 return p.opt.y*p.oxide.w*smoothstep(0.32,0.96,p.damage.y)*(0.35+0.65*p.damage.x)
}
pub fn mechanics(p:Profile)->vec4{
 let water=p.liquid.x*p.liquid.z
 let slip=p.liquid.y
 let loss=corrosion(p)
 return vec4(p.bulk.x*(1.0-0.07*loss)+water*234.0,p.bulk.y*(1.0-slip*0.49+0.19*loss),p.bulk.z*(1.0-0.27*water-0.12*slip),p.bulk.w+0.12*water)
}
fn plane(v:vec3,a:f32)->vec3{
 return vec3(v.x*cos(a)-v.y*sin(a),v.x*sin(a)+v.y*cos(a),v.z)
}
// Outer, granular corrosion product. Remove the conductor under opaque scale,
// including tangential grooves and residual varnish. Wetness is applied last.
pub fn powder(base:Surface,area:f32,grain:f32)->Surface{
 let t=saturate(area)
 if t<=0.0{return base}
 var s=base
 let bare=1.0-t
 s.metal*=bare
 if t>=0.999{s.spectrum=0.0}
 s.ior=mix(base.ior,1.425,t)
 s.rough=mix(base.rough,0.926+0.071*grain,t)
 s.clearcoat*=bare
 s.anisotropy*=bare
 s.mirror*=bare
 s.scene_reflection*=bare
 s.sheen*=bare
 s.ao*=1.0-t*(0.165-0.115*grain)
 return s
}
fn worn(f:Fragment,spec:Profile,raw:Surface,legacy:bool)->Surface{
 var s=raw
 let v=plane(f.local,spec.finish.w)
 let micro=1.0-smoothstep(0.0004,0.0036,f.pixelSpan)
 let grain=n.value3(v*472.0)
 let stain=n.value3(v*13.0)*0.45+n.value3(v*42.0)*0.29+n.value3(v*113.0)*0.17+grain*0.09
 let scratch=spec.damage.w*micro*smoothstep(0.7,0.896,n.value3(v*vec3(17.0,809.0,27.0)))
 let bloom=1.0-smoothstep(spec.damage.y-0.08,spec.damage.y+0.08,0.096+stain*0.81)
 let dust=spec.damage.z*saturate(1.2-stain+0.51*f.normal.y)
 let age=spec.damage.x*stain
 let wet=spec.liquid.x*min(1.0,spec.liquid.z*2.0)
 let coat=spec.finish.x*(1.0-0.84*age)*(1.0-scratch)
 let luma=dot(s.albedo,vec3(0.21,0.72,0.07))
 s.albedo=mix(s.albedo,vec3(luma)*vec3(1.3,1.21,1.13),age*0.72)
 s.albedo=mix(s.albedo,spec.oxide.xyz*(0.36+1.28*grain),bloom)
 s.albedo=mix(s.albedo,#afa186,dust*0.79)*(1.0-wet*0.46)*(1.0-0.32*scratch)
 s.metal*= (1.0-bloom)*(1.0-dust)
 s.rough=clamp(mix(s.rough,0.88,saturate(bloom+0.6*dust+age))+0.21*scratch-0.085*wet,0.06,1.0)
 let pit=corrosion(spec)*bloom*smoothstep(0.54,0.81,grain)
 s.height-=0.00096*pit*micro
 s.ao*=1.0-0.64*pit
 s.height+=micro*((grain-0.5)*(0.00021*bloom+0.00009*age)-0.00016*scratch)
 s.clearcoat=coat
 s.coat_rough=spec.finish.y+0.35*age*(1.0-spec.finish.y)
 s.anisotropy*=1.0-bloom
 if !legacy && bloom>0.0{
   let crust=smoothstep(0.04,0.83,bloom)
   let island=smoothstep(0.28,0.74,stain+0.09*(n.value3(v*77.0)-0.5))
   let detail=mix(0.5,grain,micro)
   let mineral=spec.oxide.xyz*(0.71+0.47*detail)*mix(vec3(0.32,0.46,0.44),vec3(1.91,1.44,1.54),island)
   s.albedo=mix(s.albedo,min(vec3(1.0),mineral)*(1.0-0.36*dust),crust)
   s=powder(s,crust,detail)
   s.height+=crust*(0.00024*(island-0.5)+0.00018*(detail-0.5))
 }
 let film=1.0-smoothstep(spec.liquid.y-0.1,spec.liquid.y+0.1,0.106+0.788*stain)
 if !legacy && bloom>0.0{
   let mantle=smoothstep(0.04,0.83,bloom)
   let pools=film*mix(1.0,smoothstep(0.15,0.75,spec.liquid.y+0.42*(stain-0.5)),mantle)
   let width=0.088+0.11*stain+mantle*(0.09+0.12*(1.0-spec.liquid.y))
   s.albedo*=1.0-0.20*pools*mantle
   return coating.film(s,pools,width,vec3(0.97,0.985,1.0),0.51*pools)
 }
 return coating.film(s,film,0.088+0.11*stain,vec3(0.97,0.985,1.0),0.51*film)
}
pub fn shadeVersion(f:Fragment,p:Profile,legacy:bool)->Surface{
 let k=i32(p.base.w)
 let v=plane(f.local,p.finish.w)
 let q=v/p.opt.w
 let crisp=1.0-smoothstep(0.32,1.55,f.pixelSpan/p.opt.w)
 let grain=n.value3(q)*crisp+0.5*(1.0-crisp)
 let cloud=n.value3(q*0.32)
 var h=(grain-0.5)*0.12
 var c=1.0+h
 var width=0.0
 if k==1 {
   let line=n.value3(q*vec3(0.039,1.0,0.16))-0.5
   h=line*0.009*crisp
   c=1.0+line*0.16*crisp
   width=0.096*crisp*line
 }else if k==2{
   h=(grain-0.5)*0.35+(cloud-0.5)*0.11
   c=0.45+grain*0.83+cloud*0.29
   width=h*0.62
 }else if k==3{
   let swirl=sin(2.3*q.y+q.x*0.8+grain*4.2+cloud*7.6+n.value3(q*4.5)*0.68)
   let seam=pow(1.0-abs(swirl),5.0)
   c=0.66+grain*0.54-0.42*seam
   h=0.001*seam
 }else if k==4{
   let stripe=n.value3(q*vec3(0.18,1.62,0.19)+vec3(cloud*1.6))
   h=0.14*(stripe-0.5)+h*0.17
   c=0.58+0.76*stripe+0.11*grain
 }else if k==5{h*=0.11;c=1.0+0.022*(grain-0.5)}
 else if k==6{h*=0.6;c=1.0+h*2.3}
 else if k==7 || k==8{
   let r=if k==8{length(q.xy+vec2(1.3,0.9))}else{length(vec2(q.x+2.9,q.z+0.5))+0.08*q.y}
   let fibre=n.value3(q*vec3(71.0,1.8,42.0))
   let wave=n.value3(q*vec3(1.42,0.58,1.42))
   let rot=r+0.126*wave+0.056*sin(2.32*q.y+0.82*q.x)+0.026*sin(q.x*6.1+2.2*q.y)
   let phase=17.7*rot+grain*3.7+cloud*6.8+0.87*sin(2.12*r)+0.23*fibre
   let ring=pow(0.5+0.5*sin(phase),4.2)
   let early=pow(0.5+0.5*sin(2.1*phase+wave*4.2),5.1)
   c=1.15-0.42*ring-0.13*early+0.52*(cloud-0.5)+0.32*(fibre-0.5)
   h=(fibre-0.5)*0.00184-0.0021*ring
   width=0.08*(fibre-0.5)
 }else if k==9{
   let g=n.value3(q*vec3(1.3,0.21,1.3)+vec3(cloud))
   let valley=1.0-smoothstep(0.017,0.123,abs(g+0.14*grain-0.57))
   let ridge=n.value3(q*vec3(4.2,0.61,4.2))
   c=(0.32+0.67*ridge+0.75*grain)*(1.0-0.86*valley)
   h=(ridge-0.5)*0.13-valley*0.18
 }else if k==10{
   let vein=pow(0.5+0.5*sin(6.28*q.y+abs(q.x)*5.1+grain*1.8),13.0)
   h=0.006*vein
   c=0.54+0.68*cloud+0.47*vein+0.22*grain
 }else if k==11{
   let pebbles=smoothstep(0.035,0.26,abs(grain-0.49))
   c=0.72+0.44*pebbles+0.18*cloud
   h=0.11*pebbles
 }else if k==12{
   let fuzz=n.value3(q*vec3(2.0,0.32,1.1))
   h=(grain-0.5)*0.086
   c=1.0+(fuzz-0.5)*crisp*0.51
 }else if k==13{
   let x=sin(q.x*TAU)
   let y=sin(q.y*TAU)
   let yarn=mix(x*x,y*y,smoothstep(-0.13,0.13,x*y))
   c=1.0+crisp*(yarn-0.46)*0.73
   h=0.106*yarn*crisp
 }
 let s=Surface{spectrum:max(0.0,-p.liquid.w),diffusion:vec3(0.008,0.0049,0.003)*p.lobe.z,wall:if k==10{0.00031}else{0.007},normal:f.normal,albedo:clamp(p.base.xyz*c,vec3(0.0),vec3(1.0)),rough:clamp(p.opt.x+width,0.06,1.0),metal:p.opt.y,ior:p.opt.z,height:h*min(0.03,p.opt.w),grain:v.y,anisotropy:p.lobe.x,sheen:p.lobe.y,scatter:vec3(p.lobe.z*(1.0-p.opt.y)),glow:p.base.xyz*p.lobe.w}
 return worn(f,p,s,legacy)
}
pub fn shade(f:Fragment,p:Profile)->Surface{
 return shadeVersion(f,p,false)
}
pub fn transmit(f:Fragment,p:Profile)->Medium{
 let q=f.local/p.opt.w
 let liquid=p.base.w>15.5
 let ripple=if liquid{0.065}else{0.0}
 let v=normalize(f.normal+vec3(sin(q.y*2.7+q.z),cos(q.x*1.9+q.z),0.0)*ripple)
 let cloud=n.value3(q)
 let abrasion=saturate(p.damage.x*cloud+p.damage.z*0.62+p.damage.w*smoothstep(0.71,0.82,n.value3(q*vec3(0.5,14.0,1.0))))
 let path=p.finish.z
 let haze=p.lobe.z*(if p.base.w==15.0{cloud*1.83}else{1.0})
 return Medium{normal:v,abbe:max(0.0,p.liquid.w),ior:p.opt.z,rough:mix(p.opt.x,0.91,abrasion),thickness:path,absorption: -log(max(vec3(0.001),p.base.xyz))/0.045,scattering:vec3(haze*12.0+abrasion*2.2),phase:0.18}
}
// Blend the two evaluated finishes, never interpolate a structure identifier.
pub fn blendLayers(a:Surface,b:Surface,amount:f32)->Surface{
 let t=saturate(amount)
 var s=a
 s.normal=normalize(mix(a.normal,b.normal,t)+vec3(0.000001))
 s.diffusion=mix(a.diffusion,b.diffusion,t)
 s.wall=mix(a.wall,b.wall,t)
 s.spectrum=if t<=0.0{a.spectrum}else{if t>=1.0{b.spectrum}else{0.0}}
 s.albedo=mix(a.albedo,b.albedo,t)
 s.rough=sqrt(mix(a.rough*a.rough,b.rough*b.rough,t))
 s.metal=mix(a.metal,b.metal,t)
 s.glow=mix(a.glow,b.glow,t)
 s.ao=mix(a.ao,b.ao,t)
 s.ior=mix(a.ior,b.ior,t)
 s.clearcoat=mix(a.clearcoat,b.clearcoat,t)
 s.coat_rough=mix(a.coat_rough,b.coat_rough,t)
 s.sheen=mix(a.sheen,b.sheen,t)
 s.scatter=mix(a.scatter,b.scatter,t)
 s.height=mix(a.height,b.height,t)
 s.grain=mix(a.grain,b.grain,t)
 s.anisotropy=mix(a.anisotropy,b.anisotropy,t)
 s.film_weight=mix(a.film_weight,b.film_weight,t)
 s.film_rough=mix(a.film_rough,b.film_rough,t)
 s.film_depth=mix(a.film_depth,b.film_depth,t)
 return s
}
