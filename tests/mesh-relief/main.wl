// Spectral relief. A nonlinear torsional drive scans 72 curved signal bands.
// Left and right steer the sweep. T modulates amplitude, L adjusts the
// moving light, R reverses, space holds the current sample.
program "频谱浮雕 / SIGNAL RELIEF" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {curve:"reinhard"}
state phase:f32=0.0
state yawAngle:f32=0.0
state swing:f32=0.48
state lamp:f32=1.0
state live:bool=true
state speed:f32=1.0
state drive:f32=0.0
state slope:f32=1.0
state residual:f32=0.0
state status:i32=0
state steps:i32=0
uniform control:vec4=vec4(0.0)
@equation(8) fn crank(x:f32,u:f32,k:f32)->f32{
  return x*(1.0+k*(x*x))-(1.0+k)*u
}
on tick(dt){
  if live {phase+=speed*dt}
  let turns=phase/3.14159265359
  let u=turns-2.0*floor(0.5*(turns+1.0))
  let q=crank_solve(u,0.0000005,u,swing)
  status=q.status
  steps=q.iterations
  residual=q.residual
  if status==0{
    drive=phase+3.14159265359*(q.point-u)
    slope=q.det
  }
}
on key "Space" down {live=!live}
on key "KeyR" down {speed=-speed}
on key "ArrowLeft" down {yawAngle-=0.25}
on key "ArrowRight" down {yawAngle+=0.25}
on key "KeyT" down {swing=1.42-swing}
on key "KeyL" down {lamp=1.25-lamp}
mesh Strip {
  displaced(10.0,4.0)
  for i in 0..65 {
    for j in 0..17 {
      let uv=vec2(f32(i)/64.0,f32(j)/16.0)
      let k=vert_full(vec3(uv,0.0),vec3(0.0,0.0,1.0),uv)
      if i>0 && j>0 {quad(k-18,k-1,k,k-17)}
    }
  }
}
struct Sample {position:vec3,n:vec3}
fn relief(uv:vec2,id:f32,c:vec4)->Sample{
  let band=(id-35.5)*0.149
  let y=5.4*uv.x-2.7
  let a=uv.y*2.7-1.35
  let b=y*1.9+band*1.15-3.0*c.x
  let beat=band*1.7-y*1.1+c.x*2.4
  let z=c.z*(sin(b)+0.45*cos(beat))
  let x=band+0.067*sin(a)
  let h=z+0.067*cos(a)
  let dz=c.z*(1.9*cos(b)+0.495*sin(beat))
  let n=vec3(sin(a),-cos(a)*dz,cos(a))
  let t=c.y
  let point=vec3(x*cos(t)+h*sin(t),y,h*cos(t)-x*sin(t))
  let normal=vec3(n.x*cos(t)+n.z*sin(t),n.y,n.z*cos(t)-n.x*sin(t))
  return Sample{position:point,n:normal}
}
fn environment(d:vec3)->vec3{
  let base=mix(vec3(0.018,0.025,0.046),vec3(0.21,0.32,0.37),smoothstep(-0.6,0.55,d.y))
  let cool=smoothstep(0.92,0.995,cos(7.8*d.x-2.9*d.z))
  let warm=smoothstep(0.86,0.99,cos(13.0*d.y+1.1*d.x))
  return base+vec3(4.2,5.8,7.4)*cool*smoothstep(0.17,0.56,d.y)+vec3(3.4,1.3,0.32)*warm*smoothstep(-0.12,0.62,d.z)
}
sky(d){
  return vec3(0.009,0.014,0.035)+vec3(0.03,0.08,0.14)*smoothstep(-0.58,0.7,d.y)
}
material Ripple two_sided {
  displace(v){return relief(v.local.xy,v.tint.x,control).position-v.world}
  varying(v){return vec4(relief(v.local.xy,v.tint.x,control).n,v.tint.x)}
  surface(f){
    let n=normalize(f.attr.xyz)
    let elapsed=control.x
    let position=f.world
    let delta=vec3(4.5*sin(elapsed*0.69),3.2,2.1+1.3*cos(elapsed))-position
    let l=normalize(delta)
    let heat=smoothstep(-0.35,0.6,sin(f.attr.w*0.13+position.y-3.0*elapsed))
    let paint=mix(vec3(0.03,0.55,0.81),vec3(0.96,0.26,0.049),heat)
    let r=reflect(-f.view,n)
    let gain=control.w*17.0/(0.6+dot(delta,delta))
    let fresnel=pow(1.0-clamp(dot(n,f.view),0.0,1.0),5.0)
    let spec=pow(max(0.0,dot(r,l)),48.0+132.0*heat)
    let diffuse=paint*(0.10+max(0.0,dot(n,l))*gain*0.58)
    let shine=environment(r)*mix(paint*0.74,vec3(1.0),fresnel)
    let pulse=pow(0.5+0.5*cos(f.local.x*18.849556+2.5*elapsed+0.31*f.attr.w),29.0)
    let result=diffuse+shine+vec3(5.8,5.2,4.1)*spec*gain+paint*pulse*0.52
    return Surface{normal:n,unlit:true,albedo:vec3(0.0),glow:result}
  }
}
world{
  for i in 0..72{
    place Strip with Ripple at Transform{} tint vec4(f32(i),0.0,0.0,1.0)
  }
}
on view(a){
  control=vec4(drive+if live {speed*a*(1.0+swing)/(60.0*slope)} else {0.0},yawAngle,swing,lamp)
  camera{eye:vec3(0.0,0.0,7.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,1.0,0.0),color:vec3(0.0),ambient:0.0}
  grade{exposure:1.0,vignette:0.0,bloom:0.0,saturation:1.0}
}
