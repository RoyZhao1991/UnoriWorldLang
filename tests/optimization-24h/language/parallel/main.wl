use bounds from "std/bounds"
// An interactive kinetic sculpture. Space pauses, R reverses. Arrow keys
// rotate the camera, L switches the key light, T reshapes the mechanism.
program "弦环 / ELASTIC DRIVE" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {curve:"reinhard"}
state phase:f32=0.0
state yawAngle:f32=0.0
state swing:f32=0.48
@range(0.125,1.0,0.125) @keys("ArrowUp","ArrowDown") @reset("Digit0") state k:f32=0.5
@choices("三次","五次") @keys("KeyM") @reset("Digit0") state fifth:bool=false
@choices("单簧","并联") @keys("KeyB") state parallel:bool=false
state lamp:f32=1.0
state live:bool=true
state speed:f32=1.0
uniform control:vec4=vec4(0.0)
// Twelve followers share a torsional drive. On each revolution the
// normalized load u runs from -1 to 1. Both springs share displacement x.
// (1+b)*x+k*x^n=(1+b+k)*u keeps angle and velocity matched at the seam.
state b:f32=0.0
state torque:f32=0.0
state drive:f32=0.0
state slope:f32=1.0
state residual:f32=0.0
state status:i32=0
state steps:i32=0
@equation(8) fn crank(x:f32,u:f32,k:f32,b:f32,fifth:bool)->f32{
  let square=x*x
  let power=if fifth {square*square} else {square}
  return x*(1.0+k*power)+b*x-(1.0+k+b)*u
}
on tick(dt){
  if live {phase+=speed*dt}
  let turns=phase/3.14159265359
  let u=turns-2.0*floor(0.5*(turns+1.0))
  b=if parallel {0.75} else {0.0}
  let q=crank_solve(u,0.0000005,u,k,b,fifth)
  status=q.status
  steps=q.iterations
  residual=q.residual
  if q.status==0{
    drive=phase+3.14159265359*(q.point-u)
    torque=b*q.point
    slope=q.det
  }
}
on key "Space" down {live=!live}
on key "KeyR" down {speed=-speed}
on key "ArrowLeft" down {yawAngle-=0.25}
on key "ArrowRight" down {yawAngle+=0.25}
on key "KeyT" down {swing=1.42-swing}
on key "KeyL" down {lamp=1.25-lamp}

fn bead(i:i32,c:vec4)->vec4{
  if i==0 {return vec4(0.0,1.35,0.0,0.81)}
  let a=f32(i)*0.5235987756+c.x*0.31
  let r=2.01+0.19*cos(3.0*a-1.4*c.x)
  let h=1.38+c.z*sin(2.0*a+c.x)
  return vec4(r*cos(a),h,r*sin(a),0.278+0.077*sin(a*5.0-c.x))
}

fn nearest(p:vec3,d:vec3,c:vec4)->vec2{
  var t=70.0
  var id=-2.0
  if d.y < -0.0001 {
    let z=-p.y/d.y
    if z>0.001 && z<t {t=z;id=-1.0}
  }
  // Enclose the swept volume across every legal control position.
  // max radius sqrt(2.20^2+0.94^2)+0.355 < 2.75, including the hub.
  if bounds.missesBall(p,d,t,vec3(0.0,1.38,0.0),2.8){return vec2(t,id)}
  for i in 0..13 {
    let b=bead(i,c)
    let q=p-b.xyz
    let u=dot(q,d)
    let delta=u*u-dot(q,q)+b.w*b.w
    if delta>0.0 {
      let v=-u-sqrt(delta)
      if v>0.001 && v<t {t=v;id=f32(i)}
    }
  }
  return vec2(t,id)
}

fn studio(d:vec3)->vec3{
  let top=smoothstep(-0.14,0.92,d.y)
  let stripe=smoothstep(0.995,0.999,cos(7.0*d.x-3.6*d.z))
  let ribbon=stripe*smoothstep(0.14,0.5,d.y)
  return mix(vec3(0.016,0.026,0.059),vec3(0.18,0.37,0.52),top)+ribbon*vec3(3.8,4.0,4.2)
}

fn gallery(ray:vec3,c:vec4)->vec3{
  let eye=vec3(sin(c.y),0.0,cos(c.y))
  let side=vec3(eye.z,0.0,-eye.x)
  let up=vec3(0.0,1.0,0.0)
  var origin=eye*6.15+up*2.56
  var dir=side*ray.x+(up*0.96-eye*0.28)*ray.y+(eye*0.96+up*0.28)*ray.z
  let key=normalize(vec3(0.66*cos(c.x*0.37)-0.28,1.0,0.5+0.48*sin(c.x*0.37)))
  var through=vec3(1.0)
  var color=vec3(0.0)
  for j in 0..3 {
    let hit=nearest(origin,dir,c)
    if hit.y < -1.5 {return color+through*studio(dir)}
    let p=origin+dir*hit.x
    var n=up
    var albedo=vec3(0.035,0.062,0.11)
    var gloss=0.34
    var shine=75.0
    if hit.y<0.0 {
      let r=length(p.xz)
      let etch=1.0-smoothstep(0.006,0.023,abs(r-2.56))
      let fine=1.0-smoothstep(0.004,0.013,abs(r-2.66))
      albedo+=vec3(2.3,1.02,0.25)*(etch+fine*0.6)
    }else{
      n=normalize(p-bead(i32(hit.y),c).xyz)
      let k=0.5+0.5*sin(hit.y*2.6)
      albedo=mix(vec3(0.018,0.18,0.25),vec3(0.94,0.31,0.075),k)
      gloss=0.44
      if hit.y==0.0 {
        gloss=0.86
        shine=190.0
        albedo=vec3(0.12,0.15,0.22)+vec3(0.81,0.27,0.052)*smoothstep(0.86,0.94,cos(n.y*24.0))
      }
    }
    origin=p+n*0.002
    let blocker=nearest(origin,key,c)
    let light=if blocker.y < -1.5 {c.w} else {0.0}
    let fresnel=gloss+(1.0-gloss)*pow(max(0.0,1.0+dot(n,dir)),5.0)
    dir=reflect(dir,n)
    let spec=pow(max(0.0,dot(dir,key)),shine)
    let lit=albedo*(0.09+1.9*light*max(0.0,dot(n,key)))+vec3(5.0,4.7,3.9)*light*spec
    color+=through*lit*(1.0-0.65*fresnel)
    through=through*(vec3(0.84)+albedo*0.14)*fresnel
  }
  return color+through*studio(dir)
}
sky(d){return gallery(d,control)}
on view(a){
  // The solver returns slope = 1+b+n*k*x^(n-1) for the active law.
  let theta=drive+if live {speed*a*(1.0+b+k)/(60.0*slope)} else {0.0}
  control=vec4(theta,yawAngle,swing,lamp)
  camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0),fov:0.927295218}
  grade{exposure:1.0,vignette:0.0,bloom:0.0,saturation:1.0}

  let ink=vec4(#f5f9ff,1.0)
  let gold=vec4(#ffcd83,1.0)
  let panel=vec4(#081827,0.85)
  rect(vec2(28.0,26.0),vec2(688.0,52.0),panel,8.0)
  text(vec2(46.0,40.0),20.0,gold,LEFT,"{fifth.label}")
  text(vec2(106.0,40.0),20.0,ink,LEFT,"{live?运行:暂停}")
  text(vec2(174.0,40.0),20.0,ink,LEFT,"k = {k:.3}     θ = {theta:.3} rad")
  let negative=torque<0.0
  let magnitude=abs(torque)
  text(vec2(468.0,40.0),20.0,gold,LEFT,"{parallel.label}    副簧力矩 = {negative?-:+}{magnitude:.3}")
  rect(vec2(28.0,646.0),vec2(566.0,46.0),panel,8.0)
  text(vec2(46.0,659.0),17.0,ink,LEFT,"{fifth.keys}  切换规律     {k.keys}  刚度     {parallel.keys}  切换并联     空格  暂停或继续     {k.reset}  复位")
}
