// Syzygy. A single camera and two glass plates superpose three separate
// optical paths. All geometry except the first mirror is behind the eye.
use s from "std/stock"
use ball from "std/sphere"
program "星仪  /  SYZYGY" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,reflectionBounces:3,reflectionLayers:1,reflectionBranches:2,
        rayMaterials:true,rayMedia:true,rayEnvironment:true,rayTriangles:13200,curve:"aces"}
const X:vec3=vec3(1.0,0.0,0.0)
const Y:vec3=vec3(0.0,1.0,0.0)
const Z:vec3=vec3(0.0,0.0,1.0)
const GOLD:vec3=vec3(1.0,0.43,0.112)
const ICE:vec3=vec3(0.21,0.72,1.0)
state time_:f32=0.0
state yaw_:f32=0.0
state pitch:f32=0.0
state magnify:f32=1.0
state drag:bool=false
state moving:bool=true
state hud:bool=true
state instrument:bool=true
state halo:bool=true
state dial:bool=true
state night:bool=false
state index:f32=2.26
uniform t:f32=0.0
uniform zoom:f32=1.0
on pointer down(_p,_b){drag=true}
on pointer up(_p,_b){drag=false}
on pointer move(_p,d){if drag{yaw_+=d.x*5.7;pitch=clamp(pitch+4.3*d.y,-1.31,1.31)}}
on pointer wheel(d){magnify=clamp(magnify*exp(-0.079*d),0.55,1.65)}
on key "Space" down {moving=!moving}
on key "KeyH" down {hud=!hud}
on key "Digit1" down {instrument=!instrument}
on key "Digit2" down {halo=!halo}
on key "Digit3" down {dial=!dial}
on key "KeyL" down {night=!night}
on key "ArrowLeft" down {index=max(1.0,index-0.09)}
on key "ArrowRight" down {index=min(2.5,index+0.09)}
on key "KeyR" down {
  time_=0.0
  yaw_=0.0
  pitch=0.0
  magnify=1.0
  instrument=true
  halo=true
  dial=true
  night=false
  index=2.26
}
on tick(dt){if moving && !drag {time_+=dt}}

mesh Sphere {ball.unit(48,24)}
mesh Pin {ball.unit(16,8)}
// Solid hoops. The local major radius is 1, minor radius 0.044.
mesh Band{
  for i in 0..129{
    let a=TAU*f32(i)/128.0
    let radial=vec3(cos(a),sin(a),0.0)
    for j in 0..13{
      let b=TAU*f32(j)/12.0
      let n=radial*cos(b)+Z*sin(b)
      let k=vert_full(radial+0.044*n,n,vec2(a,b))
      if i>0 && j>0 {quad(k-14,k-1,k,k-13)}
    }
  }
}
material Mirror{
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.04,albedo:vec3(1.0)}}
}
material Crystal medium{
  surface(f){return Medium{normal:f.normal,ior:f.tint.x,rough:0.0,thickness:0.24,absorption:vec3(0.072,0.033,0.012)}}
}
fn hair(v:f32,width:f32)->f32{return 1.0-smoothstep(width*0.28,width,abs(v))}
material Brass{
  surface(f){
    let a=f.uv.x
    let b=f.uv.y
    let edge=pow(0.5+0.5*cos(7.0*b),9.0)
    let ticks=pow(0.5+0.5*cos(144.0*a),6.0)
    let stripe=hair(cos(b),0.43)
    let inlay=stripe*(0.29+0.64*ticks)
    let c=f.tint.xyz
    let spark=pow(0.5+0.5*sin(3.0*a+1.7*b+f.tint.w+t),10.0)
    let metal=mix(c,vec3(0.018,0.038,0.05),0.94*inlay)
    return Surface{normal:f.normal,albedo:metal,metal:0.89,rough:0.245+0.16*ticks,clearcoat:0.72,
      glow:c*(0.082+0.11*edge+0.25*ticks*stripe+spark*(0.6*edge+0.12))}
  }
}
material Ocean{
  surface(f){
    let p=normalize(f.local)
    let grain=sin(7.2*p.x+5.0*p.y+2.3*sin(9.0*p.y-4.7*p.z)+1.84*p.z)
    let r=0.64*p.x+0.26*p.z+0.4*sin(4.1*p.y+1.35*p.z)+0.115*grain
    let q=0.21*cos(5.0*r)+0.095*sin(15.0*r+2.0*p.z)+0.34*r
    let vein=hair(sin(28.0*q),0.38)
    let strata=smoothstep(0.04,0.19,q)
    let c=mix(#0c3758,#28a9aa,strata)
    let rim=pow(1.0-abs(dot(f.normal,f.view)),2.2)
    let seam=hair(q-0.025,0.016)+0.53*hair(q+0.13,0.008)
    return Surface{normal:f.normal,rough:0.38,metal:0.43,albedo:c*(0.74+0.24*grain),clearcoat:0.42,
      glow:c*0.16+ICE*(0.28*rim+0.088*vein*strata)+GOLD*(0.83*seam+vein*(1.0-strata)*0.082)}
  }
}
material Void{
  surface(f){
    let p=f.world.xy-vec2(0.74,0.14)
    let mist=vec3(0.008,0.045,0.065)*exp(-0.34*dot(p,p))
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.004,0.008,0.018)+mist}
  }
}
// Angular scales live on two separate targets, illuminated via the two
// Fresnel reflections. The second fold reverses the horizontal direction.
material Corona{
  surface(f){
    let p=(vec2(f.world.z-9.21,f.world.y)/zoom)*0.682
    let r=length(p)
    let a=atan2(p.y,p.x)
    let band=exp(-23.0*(r-1.05)*(r-1.05))
    let swirl=pow(0.5+0.5*cos(143.0*r+3.7*sin(6.0*a-0.36*t)),5.0)
    let fade=0.35+0.65*pow(0.5+0.5*sin(3.0*a-0.47*t),3.0)
    let halo_=band*fade*(0.22+0.74*swirl)
    let ring=hair(r-1.207,0.005)+0.84*hair(r-1.184,0.004)
    let c=ICE*halo_+mix(GOLD,ICE,0.5+0.48*sin(a+0.3*t))*ring
    return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:if f.tint.x>0.0 {c*1.6} else {vec3(0.0)}}
  }
}
material Azimuth{
  surface(f){
    let p=vec2(5.05-f.world.x,f.world.y)*0.714/zoom
    let r=length(p)
    let a=atan2(p.y,p.x)-0.032*t
    let ticks=smoothstep(0.73,0.98,cos(144.0*a))*hair(r-1.283,0.024)
    let big=smoothstep(0.978,0.999,cos(24.0*a))*hair(r-1.259,0.055)
    let arc=hair(r-1.328,0.004)*smoothstep(-0.55,0.52,cos(6.0*a))
    let spot=exp(-3900.0*(r-1.327)*(r-1.327))*pow(0.5+0.5*cos(6.0*a),840.0)
    let c=GOLD*(14.0*ticks+30.0*big+41.0*spot)+ICE*13.0*arc
    return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:c*f.tint.x}
  }
}
sky(d,lighting){
  if !lighting{return vec3(0.0)}
  let angle=0.37*t
  let x=d.x*cos(angle)+d.z*sin(angle)
  let z=d.z*cos(angle)-d.x*sin(angle)
  let v=vec3(x,d.y,z)
  let warm=exp(-23.0*(1.0-dot(v,normalize(vec3(-0.5,0.9,-0.4)))))
  let cool=exp(-87.0*(x-0.56)*(x-0.56))*smoothstep(-0.75,0.1,d.y)
  let strip=exp(-143.0*(d.y+0.51)*(d.y+0.51))
  return vec3(0.075,0.105,0.18)+vec3(7.8,6.1,4.2)*warm+ICE*4.2*cool+GOLD*3.6*strip
}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(1.6,1.0,1.0))
  place s.Panel with Void at transform(vec3(0.0,0.0,16.0),yaw(180deg),vec3(11.0,6.0,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.199337305}
  sun{dir:vec3(0.0,1.0,-0.1),color:vec3(0.0),ambient:if night {0.0} else {1.0}}
  grade{bloom:0.083,vignette:0.2}
  t=time_
  zoom=magnify
  draw s.Panel with Crystal at transform(vec3(0.0,0.0,8.0),yaw(135deg),vec3(6.5,2.6,1.0)) tint vec4(index)
  draw s.Panel with Crystal at transform(vec3(6.3,0.0,7.7),yaw(-135deg),vec3(10.2,4.1,1.0)) tint vec4(index)
  draw s.Panel with Corona at transform(vec3(12.0,0.0,8.7),yaw(-90deg),vec3(11.8,5.8,1.0)) tint vec4(if halo {1.0} else {0.0})
  draw s.Panel with Azimuth at transform(vec3(6.0,0.0,3.0),NO_ROTATION,vec3(8.8,6.24,1.0)) tint vec4(if dial {1.0} else {0.0})
  if instrument{
    let center=vec3(0.56,0.0,13.0)
    let root=yaw(yaw_+0.21*sin(0.37*t))*axis_angle(X,pitch-0.1)*axis_angle(Z,0.235)
    let pose=root*yaw(0.24*t)
    draw Sphere with Ocean at transform(center,pose,vec3(0.493*zoom))
    for i in 0..3{
      let u=f32(i)
      let r=(0.697+0.166*u)*zoom
      let frame=root*axis_angle(Z,1.047*u+0.11*t)*axis_angle(X,0.98+0.23*sin(0.6*t+u))*axis_angle(Z,0.67*u+t*(0.26+0.13*u))
      let c=if i==1 {vec3(0.41,0.74,0.79)} else {vec3(1.0,0.65,0.28)}
      draw Band with Brass at transform(center,frame,vec3(r)) tint vec4(c,u)
      draw Pin with s.Lamp at transform(center+frame*(X*r),frame,vec3(0.047*zoom)) tint vec4(c*3.4,1.0)
    }
  }
  if hud{
    let size=hud_size()
    let x=0.066*size.x
    let paper=vec4(#fff7e2,1.0)
    let warm=vec4(#ffca8e,1.0)
    let sub=vec4(#a4c4d5,1.0)
    text(vec2(x,0.09*size.y),14.0,sub,LEFT,"U N O R I     /     W O R L D L A N G")
    line(vec2(x,0.354*size.y),vec2(x+44.0,0.354*size.y),2.0,warm)
    text(vec2(x,0.397*size.y),66.0,paper,LEFT,"星 仪")
    text(vec2(x,0.527*size.y),17.0,warm,LEFT,"S Y Z Y G Y     /     0 3")
    text(vec2(x,0.631*size.y),15.0,sub,LEFT,"两次分光    ·    三重轨道")
    text(vec2(x,0.925*size.y),14.0,sub,LEFT,"拖动旋转     滚轮缩放     1 – 3 切换光路     ← → 折射率     L 灯光     空格暂停     H 隐藏")
  }
}
