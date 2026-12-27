// Parametric sample library. Dimensions in metres, RGB values linear.
// Values describe demonstration samples, not measured engineering data.
use fx from "std/finish"
use n from "std/noise"
pub const METAL:i32=0
pub const BRUSHED:i32=1
pub const GLASS:i32=2
pub const FROST:i32=3
pub const CERAMIC:i32=4
pub const PLASTIC:i32=5
pub const RUBBER:i32=6
pub const WOOD:i32=7
pub const STONE:i32=8
pub const FABRIC:i32=9
pub const LEATHER:i32=10
pub const PAPER:i32=11
pub const WATER:i32=12
pub const TRANSLUCENT:i32=13
pub const EMISSIVE:i32=14

// For true transmission, use this function in a medium stage. The matching
// surface samples below allow continuous blending on an opaque model.
pub fn dielectric(kind:i32,f:Fragment,depth:f32)->Medium {
  let liquid=kind==WATER
  let etched=kind==FROST
  let q=f.world.xz
  let wave=if liquid{vec3(0.022*cos(q.x*23.0+f.time),0.0,0.031*sin(q.y*33.0+f.time))}else{vec3(0.0)}
  return Medium{
    normal:normalize(f.normal+wave),ior:if liquid{1.333}else{1.51},
    rough:if etched{0.52}else{0.075},thickness:max(depth,0.0),
    absorption:if liquid{vec3(0.65,0.16,0.09)}else{vec3(1.93,0.22,0.39)},
    scattering:if etched{vec3(2.6)}else{vec3(0.0)}
  }
}

pub fn sample(kind:i32,f:Fragment,wear:f32)->Surface {
  let p=f.world
  let uv=vec2(p.x+0.52*p.z,p.y-0.16*p.z)
  let px=f.pixelSpan
  let normal=f.normal
  let age=saturate(wear)
  if kind==BRUSHED{return fx.brushed(uv,f.dist,#d2d7dc,normal)}
  if kind==CERAMIC{return fx.glaze(fx.molded(p,normal,px,#a9ebe1,0.29,0.004,0.08),0.92,0.1,vec3(0.86,0.97,0.94),1.0)}
  if kind==PLASTIC{return fx.molded(p,normal,px,#ff4c26,0.33,0.0017,0.3)}
  if kind==RUBBER{return fx.rubber(uv,normal,px,#191b24,age)}
  if kind==WOOD {
    let band=sin(uv.y*185.0+12.0*n.value2(uv*vec2(3.8,12.0)))
    let grain=n.value2(uv*vec2(4.0,150.0))*(1.0-smoothstep(0.004,0.019,px))
    return Surface{normal:normal,albedo:mix(#814025,#dc9951,0.45+0.19*band+0.31*grain),rough:0.45,clearcoat:0.31,height:grain*0.00034}
  }
  if kind==STONE {
    let vein=abs(sin(p.x*8.0+11.0*n.value3(p*1.3)))
    let pigment=mix(#807977,#e4ded1,smoothstep(0.0,0.18,vein))
    return fx.molded(p,normal,px,pigment,0.48,0.008,0.25)
  }
  if kind==FABRIC{return fx.textile(uv,normal,px,#306a98,0.006,0.83)}
  if kind==LEATHER{
    let cell=n.value2(uv*110.0)
    return fx.molded(p,normal,px,mix(#663524,#b36640,cell),0.45,0.0025,0.57)
  }
  if kind==PAPER{return fx.diffuseLayer(p,normal,px,#fff4dd,0.86,vec3(0.18,0.13,0.09),0.002)}
  if kind==TRANSLUCENT{return fx.diffuseLayer(p,normal,px,#ff8878,0.36,vec3(0.9,0.34,0.19),0.009)}
  if kind==EMISSIVE{return Surface{normal:normal,albedo:#cafbef,glow:#6ffff3*1.45,rough:0.32}}
  if kind==GLASS || kind==FROST || kind==WATER{
    let liquid=kind==WATER
    return Surface{normal:normal,albedo:if liquid{#005989}else{#91c9da},
      rough:if kind==FROST{0.57}else{0.09},opacity:0.37,ior:if liquid{1.333}else{1.51},clearcoat:0.9}
  }
  let oxide=age*smoothstep(0.3,0.8,n.value3(p*6.0))
  let scratch=smoothstep(0.91,0.98,n.value2(uv*vec2(4.4,189.0)))*(1.0-smoothstep(0.001,0.008,px))
  return Surface{normal:normal,albedo:mix(#ffa960,#328281,oxide),metal:0.96-0.71*oxide,rough:0.21+0.4*oxide+0.18*scratch,height:-0.0003*scratch}
}

pub fn transition(a:Surface,b:Surface,t:f32,wet:f32)->Surface {
  let x=saturate(t)
  let surface_=Surface{
    normal:normalize(mix(a.normal,b.normal,x)),albedo:mix(a.albedo,b.albedo,x),
    rough:mix(a.rough,b.rough,x),metal:mix(a.metal,b.metal,x),glow:mix(a.glow,b.glow,x),
    clearcoat:mix(a.clearcoat,b.clearcoat,x),coat_rough:mix(a.coat_rough,b.coat_rough,x),
    coat_depth:mix(a.coat_depth,b.coat_depth,x),height:mix(a.height,b.height,x),sheen:mix(a.sheen,b.sheen,x),
    scatter:mix(a.scatter,b.scatter,x),anisotropy:mix(a.anisotropy,b.anisotropy,x),
    ior:mix(a.ior,b.ior,x),grain:mix(a.grain,b.grain,x),opacity:mix(a.opacity,b.opacity,x)
  }
  return fx.film(surface_,saturate(wet),0.083,vec3(0.96,0.98,0.995),1.0)
}

pub struct Response {mass:f32,friction:f32,restitution:f32,drag:f32}
const DENSITY:[f32;15]=[8700.0,2700.0,2460.0,2460.0,2300.0,1060.0,1110.0,640.0,2550.0,320.0,870.0,760.0,998.0,930.0,1140.0]
const GRIP:[f32;15]=[0.27,0.33,0.22,0.39,0.42,0.34,0.84,0.45,0.55,0.68,0.62,0.49,0.04,0.37,0.31]
const BOUNCE:[f32;15]=[0.35,0.42,0.6,0.55,0.37,0.52,0.86,0.39,0.24,0.07,0.29,0.11,0.01,0.62,0.33]
const DRAG:[f32;15]=[0.12,0.12,0.11,0.13,0.13,0.17,0.19,0.21,0.25,0.76,0.38,0.55,0.89,0.22,0.19]
pub fn measured(kind:i32,volume:f32)->Response {
  let i=clamp(kind,0,14)
  return Response{mass:DENSITY[i]*max(volume,0.000001),friction:GRIP[i],restitution:BOUNCE[i],drag:DRAG[i]}
}
// 0 retains original properties, 1 follows the finish, 2 takes explicit values.
pub fn response(kind:i32,volume:f32,mode:i32,original:Response,manual:Response)->Response {
  if mode==1{return measured(kind,volume)}
  if mode==2{return Response{mass:max(0.000001,manual.mass),friction:max(0.0,manual.friction),
                             restitution:saturate(manual.restitution),drag:max(0.0,manual.drag)}}
  return original
}
