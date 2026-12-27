// Metres, seconds. Separate flight from the optical reconstruction.
// Neither an observer nor a screen-space facing vector is needed.
use noise from "std/noise"
use form from "std/form"
use stock from "std/stock"
use flow from "std/flow"
/// 水膜附着时长倍率。0 只保留飞滴，1 为默认值。Does not alter flight.
@option(0.0)
pub const COHESION:f32=1.0
/// 卷气和白沫强度。0 保持清亮，1 为默认值。Does not change turbidity.
@option(0.0)
pub const AERATION:f32=1.0
/// 水膜破孔速率。0 保留连续膜，1 自然破开。Does not change the droplet count.
@option(0.0)
pub const BREAKUP:f32=1.0
const UP:vec3=vec3(0.0,1.0,0.0)
mesh Lens{
  for j in 0..6{
    let a=-1.558+3.116*f32(j)/5.0
    let y=sin(a)
    let radius=cos(a)*(1.0+y*0.28)
    for i in 0..7{
      let t=TAU*f32(i)/7.0
      let n=vec3(cos(t)*cos(a),y-0.23*cos(a)*cos(a),sin(t)*cos(a))
      vert_full(vec3(cos(t)*radius,y,sin(t)*radius),normalize(n),vec2(y,0.0))
    }
    if j>0{form.bridge(7*j-7,7*j,7,true,true)}
  }
  form.cap(0,7,false)
  form.cap(35,7,true)
  seal()
}
// Bend the support through the free edge. The actual crest and the
// receding holes are resolved inside this continuous chart, not on the
// polygon silhouette. Bake positions and normals once.
fn film(a:f32,t:f32,seed:f32)->vec3{
  let x=sin(a)
  let y=cos(a)
  let scallop=0.89+0.074*sin(4.3*x+seed)+0.035*sin(8.6*x-seed)
  let tip=y*scallop
  let lift=tip*t-0.065
  let roll=0.39*(t*t-0.61*t)
  return vec3(x*(0.92-0.22*t)+0.046*t*sin(seed+3.2*x),lift,
    0.18*x*x+tip*(roll+0.12*sin(5.9*x+seed)*t))
}
mesh Lip[4](slot){
  let seed=f32(slot)*2.4
  for j in 0..8{
    let t=f32(j)/7.0
    for i in 0..19{
      let a=(f32(i)-9.0)*0.172
      let dx=film(a+0.001,t,seed)-film(a-0.001,t,seed)
      let dy=film(a,t+0.001,seed)-film(a,t-0.001,seed)
      vert_full(film(a,t,seed),normalize(cross(dx,dy)),vec2(sin(a),t))
    }
    if j>0{form.bridge(19*j-19,19*j,19,false,false)}
  }
}
material Brine medium {
  surface(f){
    // The long tangent at the silhouette is not the projected pixel.
    // Measure perpendicular to the eye ray so a resolved drop keeps its rim.
    let dx=cross(f.worldDx,f.view)
    let dy=cross(f.worldDy,f.view)
    let pixel=sqrt(max(dot(dx,dx),dot(dy,dy)))
    let depth=f.tint.x*max(0.12,abs(dot(f.normal,f.view)))
    return Medium{normal:f.normal,rough:0.11,foam:0.02*AERATION,thickness:depth,
      coverage:smoothstep(0.0,1.3*pixel+0.00001,f.tint.x),scattering:vec3(2.6,5.6,6.9),phase:0.21}
  }
}
// Optical depth of a cloud of bubbles. Beer coverage stays bounded
// under overlap and at grazing angles. The input is radius in metres.
/// 按气泡半径、含气量、视线穿过的厚度计算覆盖率，返回 0 到 1。
pub fn bubbleCover(radius:f32,air:f32,path:f32)->f32{
  return 1.0-exp(-0.75*saturate(air)*max(0.0,path)/max(0.000001,radius))
}
// Stretch reduces optical path. Perforations grow in material space,
// leaving a thicker rim on both the contact line and the moving holes.
material Aerated medium two_sided{
  surface(f){
    let age=f.tint.y
    let t=f.uv.y
    let p=vec2(f.uv.x*3.2,t*1.95)+vec2(f.tint.x,0.47*f.uv.x)
    let scale=max(f.tint.z,0.00001)
    let pixel=f.pixelSpan/scale
    let warp=noise.value2(p)
    let q=p*2.45+vec2(warp*1.92+0.65*t,warp*0.66)
    let s=noise.value2(q)
    let fine=1.0-smoothstep(0.013,0.047,pixel)
    var a=0.5
    var b=0.5
    if fine>0.0{
      a=mix(a,noise.value2(q*2.8+vec2(1.1*s,warp)),fine)
      b=mix(b,noise.value2(q*5.1+vec2(a,1.5*s)),fine)
    }
    // Seed in material coordinates, so holes follow the accelerating rim.
    let tension=smoothstep(0.08,0.94,age*BREAKUP)
    // Thin film breaks between thicker, stretched material paths.
    // Turbulent variations at the free edge resolve *inside* the mesh.
    let amount=0.18*warp+0.38*s+0.29*a+0.15*b
    let crest=0.60+0.44*amount+0.09*(warp-0.5)
    let band=clamp(pixel*1.18,0.022,0.13)
    let cut=tension*(0.37+0.60*t)
    let dist=min(amount-cut,(crest-t)*1.65)
    let rim=1.0-smoothstep(0.0,0.077+band,abs(dist))
    let wet=smoothstep(-band,band,dist)
    let thin=(1.0-0.79*tension)*(0.36+0.65*(1.0-t)+0.93*s)
    let thickness=min(0.0038,scale*0.030)*max(0.035,thin+0.42*rim)
    let path=thickness/max(0.35,abs(dot(f.normal,f.view)))
    let air=AERATION*(0.003+0.33*a*a*b+0.081*rim+0.22*(1.0-t)*(1.0-t))*f.tint.w
    let foam=bubbleCover(0.00035,air,path)
    let n=normalize(f.normal+vec3(a-b,s-warp,b-s)*(0.46+1.35*rim))
    let coverage=wet*saturate(0.26+0.46*foam+0.21*rim+0.18*b)*smoothstep(0.0,5.0*f.pixelSpan,scale)
    return Medium{normal:if dot(n,f.view)<0.0{-n}else{n},coverage:coverage,
      rough:0.073+0.29*foam,foam:foam,phase:0.59,
      scattering:vec3(3.2,4.4,4.7)+vec3(37.0*foam),thickness:thickness}
  }
}
pub part Drop(pos:vec3,v:vec3,r:f32,age:f32){
  let speed=length(v)
  let axis=if speed<0.0001{UP}else{v/speed}
  // Stretch saturates before the filament breaks. Conserve volume.
  let k=1.0+0.90*speed/(speed+4.0)+1.24*(1.0-smoothstep(0.0,0.12,age))
  let width=r/sqrt(k)
  place Lens with Brine at transform(pos,rotation_between(UP,axis),vec3(width,r*k,width)) tint vec4(width*2.0,0.0,0.0,0.0)
}
// Capillary-inertial time of the rim, with a short attachment phase.
// A smaller parcel pinches off earlier than a heavy one.
pub fn breakTime(r:f32)->f32{
  let radius=max(0.0,r)
  return COHESION*(0.082+sqrt(radius*radius*radius/0.000073))
}
// Half-width and rise shrink together. Limit the aspect ratio before
// retracting the rim so a late or high-speed sample cannot form a spike.
/// 返回水膜半宽、升程，单位米。破裂后均为零。Half width and rise in metres.
pub fn sheet(r:f32,reach:f32,height:f32,age:f32)->vec2{
  let total=breakTime(r)
  if age<0.0 || age>=total || height<=0.0 || r<=0.0{return vec2(0.0)}
  let u=age/total
  let span=length(vec2(reach,height))
  let width=8.5*r+0.71*reach+0.73*height
  let rise=min(min(span,2.4*height),1.47*width)
  let tail=1.0-smoothstep(0.43,1.0,u)
  return vec2(width*tail*(1.0+0.39*(1.0-tail)),rise*tail)
}
// Estimate stretch from the swept area before the edge retracts.
// Once pulled thin, a receding rim should not close its holes again.
fn stretchRatio(reach:f32,height:f32,r:f32)->f32{
  let area=reach*reach+height*height
  return area/(area+400.0*r*r)
}
/// 仅附着水膜和收紧的液丝。baseY 是附着点的瞬时液面高度。
pub part Sheet(pos:vec3,v:vec3,r:f32,age:f32,baseY:f32){
  let height=pos.y-baseY
  let life=breakTime(r)
  if age<life && height>0.0 {
    let flat=length(v.xz)
    let reach=flat*age
    let size=sheet(r,reach,height,age)
    if size.y>0.0005{
      let root=vec3(pos.x-v.x*age,baseY,pos.z-v.z*age)
      let dir=if flat>0.001{atan2(v.x,v.z)}else{0.0}
      let turn=yaw(dir)*axis_angle(vec3(1.0,0.0,0.0),atan2(reach,height))
      let bend=min(size.x,size.y)
      let seed=noise.hash(i32(1000000.0*r))
      let energy=smoothstep(0.25,3.7,length(v))
      let stretch=stretchRatio(reach,height,r)
      place Lip[i32(seed*4.0)] with Aerated at transform(root,turn,vec3(size.x,size.y,bend)) tint vec4(seed*17.0,age/life*(0.88+0.22*stretch),size.x,energy)
    }
  }
}
// Resolve the pinch of a stretched parcel into a primary and a satellite.
// The transfer changes neither the visible volume nor the centre of mass.
/// 主滴和随滴的半径。用球体体积占比分配，零体积不生成随滴。
pub fn divide(r:f32,fraction:f32)->vec2{
  let f=saturate(fraction)
  return max(0.0,r)*vec2(pow(1.0-f,1.0/3.0),pow(f,1.0/3.0))
}
/// 水膜与脱落飞滴共用一条轨迹。只需要自由液滴时直接使用 Drop。
pub part Splash(pos:vec3,v:vec3,r:f32,age:f32,baseY:f32){
  mount Sheet(pos,v,r,age,baseY)
  let life=breakTime(r)
  let u=if life>0.0{age/life}else{1.0}
  let size=r*smoothstep(0.21,0.51,u)
  if size>0.0001{
    // Resolve substructure optically. The simulation still advances one
    // parcel and returns one impulse when it meets the surface again.
    let split=smoothstep(0.26,0.72,u*BREAKUP)*smoothstep(0.0017,0.004,r)
    if split>0.0 && life>0.0 {
      let seed=noise.hash(i32(1000000.0*r))
      let f=split*(0.04+0.13*seed)
      let radii=divide(size,f)
      let axis=v+UP*(9.81*age)
      let d=axis*(r*split*(3.4+3.3*seed)/max(1.0,length(axis)))
      mount Drop(pos+d*f,v,radii.x,age)
      mount Drop(pos-d*(1.0-f),v,radii.y,age)
    }else{mount Drop(pos,v,size,age)}
  }
}

/// 独立调节水雾的光学厚度，0 只保留二次飞滴。
@option(0.0)
pub const MIST:f32=1.0
/// 独立调节二次飞滴的可见度，0 只保留雾。不会产生递归飞溅。
@option(0.0)
pub const REBOUND:f32=1.0

// Bake a radial fan once. Encode launch fraction in local y, direction
// in the normal and ribbon corners in uv. A burst occupies one instance.
mesh Fan{
  for j in 0..11{
    let a=(f32(j)+0.63*noise.hash(j+601))*(TAU/11.0)
    let n=vec3(cos(a),0.0,sin(a))
    let speed=0.52+0.48*noise.hash(j+740)
    let center=n*0.11+UP*speed
    let side=cross(UP,n)*0.021
    let tip=UP*0.012
    let i=vert_full(center-side-tip,n,vec2(-1.0,-1.0))
    vert_full(center+side-tip,n,vec2(1.0,-1.0))
    vert_full(center+side+tip,n,vec2(1.0,1.0))
    vert_full(center-side+tip,n,vec2(-1.0,1.0))
    quad(i,i+1,i+2,i+3)
  }
  displaced(3.0,3.0)
}
material Spindrift blend two_sided {
  displace(v){
    let speed=v.local.y-v.uv.y*0.012
    let t=v.tint.x
    let r=v.tint.z
    let up=v.tint.y*speed
    let reach=(0.98-speed*0.54)*v.tint.y*t
    // Retire the whole ribbon at the end of its own flight, without
    // paying per-fragment lighting until the last sibling lands.
    if up<=4.905*t{
      return -(v.normal*0.11+cross(UP,v.normal)*(0.021*v.uv.x)+UP*v.local.y)*r
    }
    let h=flow.reboundHeight(up,t)
    // One half-exposure at 60 Hz, centred on the analytic position.
    let stretch=(1.0/240.0)*v.uv.y
    return v.normal*(reach+stretch*v.tint.y*0.45)+UP*(h-r*speed+stretch*(up-9.81*t))
  }
  surface(f){
    let speed=f.local.y-f.uv.y*0.012
    let u=4.905*f.tint.x/max(0.00001,speed*f.tint.y)
    let shape=saturate(1.0-dot(f.uv,f.uv))
    let opacity=shape*shape*f.tint.w*smoothstep(0.0,0.12,u)*(1.0-smoothstep(0.68,1.0,u))
    return Surface{normal:UP,particle:true,phase:0.43,albedo:vec3(0.91),opacity:opacity}
  }
}
// Soft projected density. Keep the envelope and noise in the parcel's
// frame. Dilution follows projected area as the cloud spreads.
material Aerosol blend two_sided {
  surface(f){
    let uv=f.uv*2.0-vec2(1.0)
    let edge=saturate(1.0-dot(uv,uv))
    if edge<=0.0{return Surface{normal:UP,particle:true,albedo:vec3(0.0),opacity:0.0}}
    let a=f.tint.x
    let p=uv*vec2(3.65,2.4)+f.tint.zw
    let n=noise.value2(p+vec2(0.0,a*0.71))
    let m=noise.value2(p*2.73+vec2(n,n+a))
    let depth=edge*edge*(0.21+3.22*n*m)
    let opacity=1.0-exp(-f.tint.y*depth)
    return Surface{normal:UP,particle:true,phase:0.25,albedo:vec3(0.89,0.92,0.94),opacity:opacity}
  }
}
/// 从同一次撞击重建独立的弹道和缓慢扩散的微滴团。无需额外模拟循环。
pub part Reentry(cloud:flow.Mist,eye:vec3){
  let anchor=cloud.anchor
  let r=cloud.radius
  let age=cloud.age
  let strength=cloud.strength
  if age>=0.0 && age<1.0 && strength>0.0 && r>0.0 {
    let t=cloud.elapsed
    // Only the ejected share of the impact velocity drives the crown.
    let lift=cloud.lift*(0.78+0.22*fract(cloud.seed*31.51))
    if REBOUND>0.0 && strength>0.015 && t*4.905<lift && t>0.0 {
      let opacity=REBOUND*smoothstep(0.015,0.45,strength)
      let scale=max(r,lift*lift*0.089)
      place Fan with Spindrift at transform(anchor,yaw(TAU*cloud.seed),vec3(scale)) tint vec4(t,lift,scale,opacity)
    }
    if MIST>0.0 {
      let expansion=age*(2.0-age)
      let width=r*(0.92+3.16*expansion)
      let height=r*(0.45+1.59*expansion)
      let center=anchor+UP*(r*(0.05+0.95*expansion))
      let dir=eye-center
      if dot(dir,dir)>0.000001 {
        let face=rotation_between(vec3(0.0,0.0,1.0),normalize(dir))
        let opacity=MIST*0.21*strength*smoothstep(0.0,0.13,age)*(1.0-smoothstep(0.13,1.0,age))/(1.0+6.5*age)
        let seed=vec2(cloud.seed,fract(cloud.seed*17.31))*43.0
        place stock.Panel with Aerosol at transform(center,face,vec3(width*2.0,height*2.0,1.0)) tint vec4(age,opacity,seed)
      }
    }
  }
}
