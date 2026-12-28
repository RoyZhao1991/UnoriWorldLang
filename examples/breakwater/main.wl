// Headland. Only the silvered pane at z=0 is inside the camera frustum.
// Sunlight, sky, bubble coverage and the resolved wave spectrum meet at
// the same deep interface. The sea has no screen-space backdrop.
use s from "std/stock"
use form from "std/form"
use n from "std/noise"
use waves from "std/waves"
use offshore from "std/offshore"
use pool from "std/basin" with {NX:185,NZ:145,DX:0.10,DEPTH:0.83,DAMPING:0.85}
program "岬灯   /   HEADLAND" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,rayEnvironment:true,rayTriangles:13200,curve:"aces"}
const ALT:f32=2.52
const PITCH:f32=0.096
const FOV:f32=0.70
const MID:vec2=vec2(0.0,9.1)
const TOWER:vec3=vec3(-7.4,0.92,24.4)
const KEY:vec3=vec3(0.256,0.061,1.0)
const GOLD:vec3=vec3(1.0,0.428,0.116)
state frame:i32=0
state active:bool=true
state whitecaps:bool=true
state direct:bool=true
state lightOn:bool=true
state heavy:bool=true
state hud:bool=true
state dragging:bool=false
state strength:f32=1.0
state strikes:i32=0
state last:vec2=vec2(0.0)
uniform clock:f32=0.0
uniform wind:f32=0.051
uniform bubbles:f32=1.0
uniform beacon:f32=1.0

fn reset(){
  pool.reset()
  strikes=0;dragging=false;last=vec2(0.0)
}
on key "KeyR" down {
  reset();frame=0;active=true;hud=true
  whitecaps=true;direct=true;lightOn=true;heavy=true;strength=1.0
}
on key "KeyH" down {hud=!hud}
on key "KeyF" down {whitecaps=!whitecaps}
on key "KeyL" down {direct=!direct}
on key "KeyB" down {lightOn=!lightOn}
on key "KeyW" down {heavy=!heavy}
on key "KeyC" down {reset()}
on key "Space" down {active=!active}
on pointer wheel(d){strength=clamp(strength*exp(-0.14*d),0.25,1.65)}
// Unfold the mirror and intersect the ray with the undisturbed waterline.
fn drop(p:vec2,first:bool){
  let q=p*tan(FOV*0.5)
  let dist=ALT/max(0.001,PITCH-q.y)
  let spot=vec2(q.x*sqrt(1.0+PITCH*PITCH)*dist,dist*(1.0+PITCH*q.y)-1.996)
  let delta=abs(spot-MID)
  if delta.x>8.68 || delta.y>6.76 {return}
  if first || distance(spot,last)>0.17{
    pool.push(spot-MID,if first{0.66}else{0.45},if first{2.05}else{0.74},vec2(0.0),0.84)
    if !active {pool.advance(1.0/60.0)}
    strikes+=1;last=spot
  }
}
on pointer down(p,_b){dragging=true;drop(p,true)}
on pointer move(p,_d){if dragging {drop(p,false)}}
on pointer up(_p,_b){dragging=false}
on tick(dt){
  if active{
    frame+=1
    if strikes>0 {pool.advance(dt)}
  }
}
fn bell(x:f32)->f32{return exp(-x*x)}
fn weather(d:vec3,lit:bool)->vec3{
  let q=d.xy/max(0.10,d.z)
  let p=q-KEY.xy
  let r=length(p)
  let haze=exp(-5.6*abs(d.y))
  let peach=vec3(1.0,0.314,0.125)
  let hot=vec3(1.0,0.61,0.31)
  let skyColor=mix(vec3(0.009,0.075,0.148),vec3(0.099,0.173,0.253),haze)
  let warmth=exp(-3.51*r)
  let light=skyColor+peach*warmth*(0.43+0.81*haze)+hot*(1.81*exp(-16.0*r))
  if lit {return light}
  let drift=vec2(0.008*clock,0.0)
  let clouds=n.fbm2(q*vec2(4.7,19.0)+drift,5)
  let veil=smoothstep(0.41,0.74,clouds)
  let belt=exp(-32.0*abs(p.y+0.03-0.01*clouds))
  let rim=bell(18.0*(clouds-0.54))*(0.18+belt)
  let disc=1.0-smoothstep(0.0265,0.0276,r)
  let high=bell((r-0.028)*106.0)
  let sunset=hot*(disc*9.0+rim*warmth+high*0.38)
  var air=mix(light,vec3(0.027,0.052,0.099)+peach*warmth*0.54,veil*0.84)+sunset
  for i in 0..3{
    let j=f32(i)
    let f=vec2(q.x*5.2+1.17*j,13.55*j)
    let hill=n.fbm2(f,5)
    let shore=0.043+0.14*smoothstep(0.21,0.69,abs(q.x-0.02))
    let h=hill*shore-0.017*j-0.024+0.009*n.fbm2(f*17.0,3)
    let coast=exp(-39.0*abs(q.y+0.017))
    let color=mix(vec3(0.086,0.124,0.164),peach*0.37,warmth)*exp(-0.81*j)
      +peach*coast*0.22*warmth+vec3(0.027,0.033,0.049)*coast
    air=mix(air,color,1.0-smoothstep(h-0.001,h+0.0001,q.y))
  }
  return air
}
sky(d,lighting){return weather(d,lighting)}
// The mirror's unoccluded background and the environment use the same sky.
// The lower lip of this scrim sits above the low solar rays to the
// open water. Surface colour is sampled in the unfolded view direction.
material Horizon {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:weather(-f.view,false)}}
}
material Mirror {
  surface(f){
    return Surface{normal:f.normal,albedo:vec3(1.0),rough:0.02,metal:1.0}
  }
}

// A perspective mesh concentrates the short waves in the foreground.
mesh Sea {
  for j in 0..69{
    let v=f32(j)/68.0
    let z=2.25+6.0*v+4.6*v*v+119.0*pow(v,13.0)
    for i in 0..73{
      let x=(f32(i)/36.0-1.0)*(2.0+z)*0.756
      let p=vec2(x,z)
      let k=vert_full(vec3(x,0.0,z),vec3(0.0,1.0,0.0),(p-MID)/pool.SIZE+vec2(0.5))
      if i>0 && j>0 {quad(k-74,k-1,k,k-73)}
    }
  }
  seal()
  displaced(1.1,1.1)
}
fn ripple(uv:vec2)->vec4{return pool.read(uv)*waves.envelope(uv,0.054)}
fn swell(p:vec2)->vec4{
  return offshore.waveState(p+vec2(3.72,16.48),clock,wind)
}
material Water medium deep {
  displace(v){
    let w=swell(v.world.xz)
    return vec3(0.0,0.68*w.x+ripple(v.uv).x,0.0)
  }
  surface(f){
    let p=f.world.xz
    let w=swell(p)
    let disturbance=ripple(f.uv)
    // Use the shorter footprint near the horizon for transverse detail.
    let span=max(0.0003,min(f.pixelSpan,0.00128*(p.y+2.0)))
    let cap=waves.spectrum(p,clock,vec2(0.31,-0.93),1.24,sqrt(wind)*0.325,span)
    let slope=0.74*w.yz+cap.xy+disturbance.yz
    let normal=normalize(vec3(-slope.x,1.0,-slope.y))
    let crest=smoothstep(0.095,0.245,w.x)*smoothstep(0.109,0.297,w.w)
    // Restrict whitecaps to compressed, steep crests on the leading face.
    let front=smoothstep(0.021,0.154,KEY.y-0.68*dot(w.yz,KEY.xz))
    let flow=p*vec2(6.3,8.7)+vec2(-0.73,0.91)*clock
    let fleck=n.value2(flow)*0.61+n.value2(flow*5.5)*0.39
    let neck=n.value2(flow*0.47+vec2(0.0,clock*0.56))
    let spray=smoothstep(0.12,0.78,crest+0.25*neck)*front
    let surf=smoothstep(0.39,0.81,0.39*spray+fleck*0.81)*spray
    let shore=smoothstep(19.2,22.0,p.y)*(1.0-smoothstep(-4.1,-2.43,p.x))
    let wake=shore*bell((p.y-22.49+0.37*sin(p.x+clock*1.65))*1.35)
    let foam=bubbles*saturate(disturbance.w+(surf+0.83*wake)*(0.202+1.29*fleck))
    return Medium{normal:normal,ior:1.333,rough:0.062,foam:foam,
      absorption:vec3(0.86,0.058,0.072),scattering:vec3(0.026,0.258,0.164),phase:0.52,
      slope_variance:cap.z,pixel_variance:0.00017,crest_path:crest*0.62*front}
  }
}
mesh Revetment{
  crease(27deg)
  for j in 0..3{
    for i in 0..19{
      let k=i+19*j
      let u=f32(i)-12.0
      let a=0.82+0.41*n.hash(k+72)
      let x=0.79*u-0.36*f32(j)+0.19*n.hash(k+438)
      let z=f32(j)*0.85+0.42*n.hash(k+13)-0.95
      let h=0.15+1.23*n.hash(k+9)-0.24*f32(j)-0.34*max(0.0,u)-0.24*bell((u+5.5)*0.71)
      form.rod(vec3(x,-2.0,z),vec3(x+0.79*n.hash(k)-0.32,h,z+0.72*n.hash(k+325)),a,a*0.66,6)
    }
  }
  for j in 0..26{
    let p=vec3(0.47*f32(j)-8.4,-1.78,-1.26-0.51*n.hash(j))
    let v=vec3(0.39*n.hash(j+22),0.58+0.94*n.hash(j+156),0.29*n.hash(j+95))
    form.rod(p,p+v,0.65,0.12+n.hash(j+572)*0.42,5)
  }
}
material Stone {
  surface(f){
    let texture_=n.fbm3(f.local*vec3(2.8,7.2,2.8),3)
    let rock=vec3(0.054,0.058,0.064)*(0.24+1.4*texture_)
    let face=dot(f.normal,normalize(vec3(1.0,0.33,-0.5)))
    let edge=GOLD*(0.054*pow(saturate(face),3.0)*texture_)
    return Surface{normal:f.normal,albedo:rock,rough:0.46,glow:rock*0.16+edge}
  }
}
fn course(a:f32,b:f32,r:f32,s:f32){
  form.rod(vec3(0.0,a,0.0),vec3(0.0,b,0.0),r,s,24)
}
mesh Tower {
  crease(32deg)
  course(-0.52,0.23,0.95,0.91)
  course(0.23,4.21,0.78,0.49)
  course(4.21,4.42,0.50,0.81)
  course(4.42,4.51,0.86,0.86)
  course(4.51,5.24,0.42,0.42)
  course(5.24,5.33,0.59,0.59)
  course(5.33,5.81,0.55,0.07)
  course(5.81,6.12,0.048,0.023)
  for i in 0..12{
    let a=TAU*f32(i)/12.0
    let b=a+TAU/12.0
    let p=vec3(cos(a),0.0,sin(a))*0.79
    let q=vec3(cos(b),0.0,sin(b))*0.79
    form.rod(p+vec3(0.0,4.52,0.0),p+vec3(0.0,4.86,0.0),0.016,0.016,5)
    form.rod(p+vec3(0.0,4.86,0.0),q+vec3(0.0,4.86,0.0),0.019,0.019,5)
  }
}
material Porcelain {
  surface(f){
    let y=f.local.y
    let angle=atan2(f.local.x,-f.local.z)
    let red=vec3(0.56,0.054,0.022)
    let white=vec3(0.87,0.79,0.62)
    let metal=vec3(0.021,0.035,0.048)
    let stripe=if y>1.98 && y<3.37 {red} else {white}
    let casing=if y>4.37 || y<0.24 {metal} else {stripe}
    let pane=abs(y-4.87)<0.36 && length(f.local.xz)<0.46 && abs(cos(6.0*angle))>0.085
    let window=abs(fract(1.11*y)-0.5)<0.18 && abs(angle)<0.13 && y<4.1
    let light=if pane{GOLD*(0.08+7.1*beacon)}else{if window{GOLD*1.08}else{vec3(0.0)}}
    return Surface{normal:f.normal,albedo:casing,rough:0.51,glow:light+casing*0.034}
  }
}
material Flare blend {
  surface(f){
    let p=f.local.xy
    let r=length(p)
    let flare=0.38*bell(r*6.4)+0.82*bell(r*18.0)
    let beam=bell(p.y*101.0)*bell(p.x*3.9)
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:GOLD*2.5,unlit:true,
      opacity:saturate((flare+beam*0.43)*beacon)}
  }
}
mesh Wing {
  var first=-1
  for j in 0..9{
    let u=f32(j)/8.0
    let arch=0.18*sin(PI*u)+0.08*sin(1.58*PI*u)
    let p=vec3(u,arch,0.157*u*u)
    let tip=0.024+0.084*(1.0-u*u)
    first=form.ribbon(first,p-vec3(0.0,tip,0.056),p+vec3(0.0,tip,0.067),false)
  }
}
mesh Body {
  form.rod(vec3(0.0,0.0,-0.36),vec3(0.0),0.036,0.105,6)
  form.rod(vec3(0.0),vec3(0.0,0.0,0.49),0.105,0.024,6)
}
material Petrel two_sided {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.034,0.032,0.044)}}
}
world{
  place s.Panel with Mirror at transform(vec3(0.0,ALT,0.0),NO_ROTATION,vec3(3.6,2.4,1.0)) radiance vec3(0.0)
  place s.Panel with Horizon at transform(vec3(0.0,7.82,27.0),yaw(180deg),vec3(48.0,11.88,1.0))
  place Revetment with Stone at translate(TOWER)
  place Tower with Porcelain at translate(TOWER)
  place Sea with Water at translate(vec3(0.0))
}
on view(_a){
  clock=f32(frame)/60.0
  bubbles=if whitecaps{1.0}else{0.0}
  wind=strength*if heavy{0.049}else{0.004}
  beacon=if lightOn{0.12+0.88*pow(0.5+0.5*cos(clock*1.6),10.0)}else{0.0}
  camera{eye:vec3(0.0,ALT,2.0),look:vec3(0.0,ALT-2.0*PITCH,0.0),fov:FOV}
  grade{bloom:0.119,vignette:0.39}
  let energy=if direct{vec3(2.64,1.32,0.49)}else{vec3(0.0)}
  sun{dir:KEY,color:energy,ambient:1.15,source_angle:0.69deg}
  light{at:TOWER+vec3(1.22,3.74,-0.52),color:GOLD*2.03,radius:5.1,size:0.8}
  if lightOn {
    light{at:TOWER+vec3(0.0,4.94,-0.61),color:GOLD*(16.0*beacon),radius:20.0,size:0.45}
    draw s.Panel with Flare at transform(TOWER+vec3(0.235,4.76,-0.86),yaw(180deg),vec3(4.3))
  }
  for i in 0..6{
    let k=f32(i)
    let u=n.hash(i+735)
    let flight=52.0*(fract(0.486+0.036*clock+0.028*k)-0.5)
    let height=4.34+1.47*u+0.29*sin(0.94*clock+k)
    let bank=0.28*sin(clock*1.1+u*14.0)
    let flap=0.36*sin(clock*4.68+u*51.0)
    let pos=vec3(flight,height,18.7+1.52*n.hash(i+31))
    let scale=vec3(0.206+0.191*u)
    draw Body with Petrel at transform(pos,axis_angle(vec3(0.0,0.0,1.0),bank),scale)
    draw Wing with Petrel at transform(pos,axis_angle(vec3(0.0,0.0,1.0),bank+flap),scale)
    draw Wing with Petrel at transform(pos,axis_angle(vec3(0.0,0.0,1.0),bank-flap)*yaw(180deg),scale)
  }
  if hud{
    let size=hud_size()
    let l=0.052*size.x
    let r=size.x-l
    let y=0.068*size.y
    let paper=vec4(#fff7e1,1.0)
    let glow=vec4(#ffca82,1.0)
    text(vec2(l,y),36.0,paper,LEFT,"岬 灯")
    text(vec2(l,y+56.0),12.0,glow,LEFT,"H E A D L A N D")
    text(vec2(l,size.y-y-14.0),14.0,paper,LEFT,"点击或拖动水面    滚轮调风    C 清除涟漪    F 泡沫")
    text(vec2(r,size.y-y-14.0),14.0,paper,RIGHT,"W 风浪    L 日照    B 灯塔    空格 暂停    R 复位    H 隐藏")
  }
}
