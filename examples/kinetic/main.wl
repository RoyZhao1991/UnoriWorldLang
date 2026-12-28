// A row of articulated toroidal hoops and its virtual image in the floor.
// Left/right turn the assembly. T changes stroke, L the spot, R the drive.
// Space holds the current pose. All distances are in scene units.
program "潮弦 / KINETIC" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {curve:"reinhard"}
state phase:f32=0.0
state yawAngle:f32=0.0
state swing:f32=0.48
state lamp:f32=1.0
state live:bool=true
state speed:f32=1.0
uniform control:vec4=vec4(0.0)
on tick(dt){if live {phase+=speed*dt}}
on key "Space" down {live=!live}
on key "KeyR" down {speed=-speed}
on key "ArrowLeft" down {yawAngle-=0.25}
on key "ArrowRight" down {yawAngle+=0.25}
on key "KeyT" down {swing=1.42-swing}
on key "KeyL" down {lamp=1.25-lamp}

mesh Sleeve {
  displaced(11.0,4.0)
  for i in 0..129 {
    for j in 0..17 {
      let uv=vec2(f32(i)/128.0,f32(j)/16.0)
      let k=vert_full(vec3(uv,0.0),vec3(0.0,0.0,1.0),uv)
      if i>0 && j>0 {quad(k-18,k-1,k,k-17)}
    }
  }
}
const FLOOR:f32 = -1.24
const UP:vec3=vec3(0.0,1.0,0.0)
struct Ring {p:vec3,n:vec3}
fn band(uv:vec2,id:f32,c:vec4)->Ring{
  let a=uv.x*TAU
  let b=uv.y*TAU
  let k=(abs(id)-13.0)/12.0
  let u=k*4.9-c.x*0.83
  let h=0.55+0.24*sin(u)
  let center=vec3(k*4.33,h,0.38*cos(u))
  let y=0.88+c.y+1.46*k+c.z*sin(1.4*u+c.x*0.22)
  let across=vec3(cos(y),0.0,sin(y))
  let axis=vec3(-sin(y),0.0,cos(y))
  let r=1.17+0.31*cos(u*1.31)
  let radial=across*cos(a)+UP*sin(a)
  let n=radial*cos(b)+axis*sin(b)
  let p=center+radial*r+n*(0.058+0.013*sin(k*11.0))
  let q=if id<0.0 {vec3(p.x,2.0*FLOOR-p.y,p.z)} else {p}
  return Ring{p:q,n:n}
}
fn booth(d:vec3)->vec3{
  let dusk=mix(vec3(0.024,0.035,0.070),vec3(0.20,0.32,0.44),smoothstep(-0.45,0.57,d.y))
  let rim=smoothstep(0.94,0.995,cos(8.5*d.x-2.7*d.z))
  let warm=smoothstep(0.89,0.99,cos(13.0*d.y+1.1*d.x))
  return dusk+vec3(4.2,5.8,7.4)*rim*smoothstep(0.17,0.56,d.y)+vec3(3.4,1.3,0.32)*warm*smoothstep(-0.12,0.62,d.z)
}
fn tile(d:vec3)->vec3{
  let point=vec2(0.0,7.0)+d.xz*(FLOOR/min(-0.001,d.y))
  let radius=length(point*vec2(0.48,1.0))
  let brass=smoothstep(0.968,0.996,cos(51.0*radius))
  let patch=1.0/(1.0+0.17*radius*radius)
  return vec3(0.006,0.013,0.024)+vec3(0.05,0.095,0.15)*patch+vec3(0.9,0.56,0.16)*brass*patch*0.08
}
sky(d){
  let wall=booth(d)*0.28
  let floor=tile(d)+booth(vec3(d.x,-d.y,d.z))*0.078
  return mix(floor,wall,smoothstep(-0.18,-0.1,d.y))
}
material Alloy two_sided {
  displace(v){return band(v.local.xy,v.tint.x,control).p-v.local}
  varying(v){return vec4(band(v.local.xy,v.tint.x,control).n,v.tint.x)}
  surface(f){
    let id=f.attr.w
    let flip=if id<0.0 {-1.0} else {1.0}
    let p=vec3(f.world.x,FLOOR+flip*(f.world.y-FLOOR),f.world.z)
    let n=normalize(f.attr.xyz)
    let eye=f.view*vec3(1.0,flip,1.0)
    let k=(abs(id)-13.0)/12.0
    let t=control.x
    let key=vec3(4.5*sin(t*0.69),3.2,2.1+1.3*cos(t))
    let delta=key-p
    let lit=normalize(delta)
    let blue=vec3(0.035,0.50,0.75)
    let copper=vec3(0.96,0.34,0.068)
    let heat=smoothstep(-0.27,0.18,cos(4.8*k+t*0.3))
    let paint=mix(blue,copper,heat)
    let brushed=0.79+0.19*cos(f.local.y*125.66)
    let r=reflect(-eye,n)
    let lampGain=control.w*17.0/(0.6+dot(delta,delta))
    let fresnel=pow(1.0-clamp(dot(n,eye),0.0,1.0),5.0)
    let spec=pow(max(0.0,dot(r,lit)),48.0+132.0*heat)
    let diffuse=paint*(0.10+max(0.0,dot(n,lit))*lampGain*0.58)*brushed
    let shine=booth(r)*mix(paint*0.74,vec3(1.0),fresnel)
    let emission=pow(0.5+0.5*cos(f.local.x*18.849556+2.5*t+7.8*k),29.0)
    var result=diffuse+shine+vec3(5.8,5.2,4.1)*spec*lampGain+paint*emission*0.52
    if id<0.0 {
      let reflectance=0.12+0.47*pow(1.0-abs(eye.y),5.0)
      result=tile(-f.view)+result*vec3(0.47,0.68,0.82)*reflectance
    }
    return Surface{normal:n,unlit:true,albedo:vec3(0.0),glow:result}
  }
}
world {
  for i in 0..25 {
    let id=f32(i+1)
    place Sleeve with Alloy at Transform{} tint vec4(id,0.0,0.0,1.0)
    place Sleeve with Alloy at Transform{} tint vec4(-id,0.0,0.0,1.0)
  }
}
on view(a){
  control=vec4(phase+if live {speed*a/60.0} else {0.0},yawAngle,swing,lamp)
  camera{eye:vec3(0.0,0.0,7.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,1.0,0.0),color:vec3(0.0),ambient:0.0}
  grade{exposure:1.0,vignette:0.0,bloom:0.0,saturation:1.0}
}
