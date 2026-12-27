// Motes. A mirror at Z=0 looks back past the moving wings towards two lamps.
// All visible colour comes from light scattered by scales and airborne dust.
use s from "std/stock"
use n from "std/noise"
program "鳞光   /   MOTES" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,reflectionLayers:6,rayMaterials:true,rayEnvironment:true,rayTriangles:288,curve:"aces"}

const HOME:vec2=vec2(0.92,0.82)
state frame:i32=0
state run:bool=true
state hud:bool=true
state lamps:bool=true
state ambient:bool=true
state shutter:bool=false
state held:bool=false
state beam:vec2=HOME
state g:f32=0.38
uniform time:f32=0.0
uniform phase:f32=0.38
on tick(_dt){if run {frame+=1}}
on pointer down(p,_button){held=true;beam=p*2.85}
on pointer move(p,_delta){if held{beam=p*2.85}}
on pointer up(_p,_button){held=false}
on pointer wheel(d){g=clamp(g-0.048*d,-0.66,0.66)}
on key "Space" down{run=!run}
on key "KeyP" down{g=-g}
on key "KeyL" down{lamps=!lamps}
on key "KeyE" down{ambient=!ambient}
on key "KeyB" down{shutter=!shutter}
on key "KeyH" down{hud=!hud}
on key "KeyR" down{
  frame=0;run=true;lamps=true;ambient=true;shutter=false;hud=true;held=false
  g=0.38;beam=HOME
}

fn bell(d:f32,k:f32)->f32 {let q=d*k;return exp(-q*q)}
fn vein(a:f32,outer:bool)->f32{return if outer{(a+0.24)*7.0}else{(a+1.54)*9.0}}
fn radius(a:f32,outer:bool)->f32{
  let ripple=0.013*cos(TAU*vein(a,outer))
  if outer {
    let l=0.83+0.22*smoothstep(-0.29,0.0,a)+0.36*smoothstep(0.16,0.57,a)
    return (l+ripple)*smoothstep(-0.42,-0.17,a)*(1.0-smoothstep(0.49,1.38,a))
  }
  let l=0.81+0.155*cos(2.0*a+0.8)+0.26*bell(a+1.09,23.0)
  return (l+1.4*ripple)*smoothstep(-1.55,-1.18,a)*(1.0-smoothstep(-0.41,-0.10,a))
}
// The membranes are radial fans. Bending the hinges changes their actual
// silhouette, incidence angles and the shadow paths between the two pairs.
fn membrane(outer:bool){
  let edge=if outer{vec2(-0.42,1.38)}else{vec2(-1.55,-0.10)}
  let normal=vec3(0.0,0.0,1.0)
  let root=vert_full(vec3(0.0),normal,vec2(0.0))
  for j in 1..65{
    let a=mix(edge.x,edge.y,f32(j)/65.0)
    let p=vec2(cos(a),sin(a))*radius(a,outer)
    let i=vert_full(vec3(p,0.0),normal,p)
    if j>1{tri(root,i-1,i)}
  }
}
mesh Fore {membrane(true)}
mesh Hind {membrane(false)}
material Scales blend two_sided {
  surface(f){
    let p=f.uv
    let a=atan2(p.y,p.x)
    let top=f.tint.x>0.5
    let q=length(p)/max(0.02,radius(a,top))
    let k=vein(a,top)+0.21*sin(5.0*q+a)
    let d=abs(fract(k+0.5)-0.5)
    let fibers=n.value2(vec2(77.0*k,22.0*q))
    let fleck=n.value2(p*284.0)
    let cell=smoothstep(0.006,0.086,d)
    let fringe=bell(q-0.954,90.0)+0.4*bell(q-0.83,142.0)
    let wave=0.5+0.5*sin(17.0*q+4.5*a-0.9*d+0.32*fibers)
    let silk=0.29+0.52*fibers+0.41*fleck
    let blue=mix(vec3(0.032,0.029,0.25),vec3(0.035,0.78,0.97),wave)
    let fire=vec3(1.0,0.46,0.08)
    let band=bell(q+0.05*sin(4.4*a)-0.72,15.0)
    let line=bell(d,71.0)
    let ash=smoothstep(0.75,0.98,fleck)
    let spots=bell(d-0.48,6.7)*bell(q-0.884,34.0)
    let ink=vec3(0.003,0.005,0.017)
    let fade=smoothstep(0.01,0.5,q)*(1.0-smoothstep(0.70,0.97,q))
    var color=mix(ink,blue,fade*cell*silk)
    color+=fire*(band*cell*0.55+fringe*0.55+0.088*line+0.7*ash)*silk
    color+=vec3(0.93,0.92,0.66)*spots
    if top {
      let stripe=bell(q-0.622+0.048*cos(5.2*a)-0.04*d,28.0)
      let tip=smoothstep(0.63,0.80,q)
      let glimmer=bell(q-0.669+0.05*cos(5.2*a),104.0)
      color*=1.0-0.62*tip
      color+=vec3(0.95,0.63,0.184)*cell*silk*(0.55*stripe+0.55*glimmer+0.32*spots)
    } else {
      let point=vec2(0.475,-0.38)
      let rad=length((p-point)*vec2(0.92,1.0))
      let eye=ink+fire*bell(rad-0.101,81.0)+vec3(0.18,0.53,1.0)*bell(rad-0.07,130.0)
      let pin=bell(distance(p,point+vec2(0.015,0.033)),127.0)
      color=mix(eye*silk+vec3(pin),color,smoothstep(0.123,0.143,rad))
    }
    return Surface{normal:f.normal,albedo:min(color,vec3(1.0)),particle:true,phase:phase,opacity:0.87+0.1*fibers}
  }
}
material Velvet blend two_sided {
  surface(f){
    let p=f.local.xy
    let tuft=n.value2(vec2(p.x,p.y*2.2)*156.0)
    let body=length((p+vec2(0.0,0.055))*vec2(19.4,3.5))
    let head=length((p-vec2(0.0,0.202))*vec2(16.7,21.0))
    let hull=min(head,body)-0.13*tuft
    let t=saturate((p.y-0.222)*4.5)
    let feeler=abs(abs(p.x)-0.027-0.135*t*t-0.045*t)
    let plume=0.26*bell(feeler,52.0)*pow(0.5+0.5*cos(t*134.0+130.0*feeler),2.0)
    let stem=(plume+bell(feeler,230.0))*smoothstep(0.0,0.036,t)*(1.0-smoothstep(0.97,1.0,t))
    let nap=0.55+0.42*sin(132.0*p.y)
    let bead=bell(distance(vec2(abs(p.x),p.y),vec2(0.043,0.208)),72.0)
    let c=vec3(0.012,0.017,0.038)+vec3(0.94,0.5,0.145)*(0.21*bell(hull-0.89,6.0)+stem+0.054*nap+0.96*bead)
    let a=max(stem,1.0-smoothstep(0.89,1.07,hull))
    return Surface{normal:f.normal,albedo:min(c*(0.3+0.84*tuft),vec3(1.0)),particle:true,phase:phase,opacity:saturate(a)}
  }
}
fn pollen(p:vec2)->f32{
  let cell=floor(p)
  let h=n.hash2(i32(cell.x),i32(cell.y))
  let v=n.hash2(23+i32(cell.x),i32(cell.y))
  let r=length(fract(p)-vec2(0.2+0.6*h,0.2+0.6*v))
  return bell(r,11.0+29.0*h)*smoothstep(0.67,0.93,v)
}
material Dust blend two_sided {
  surface(f){
    let p=f.world.xy*0.4
    let drift=p-vec2(0.065*sin(5.0*p.y+time*0.27),time*0.046)
    let haze=n.fbm2(drift*vec2(2.2,1.35),4)
    let grains=pollen(drift*17.0)+0.47*pollen(7.0*p+vec2(time*0.16,time*0.33))
    let a=0.024+0.38*haze*haze+0.82*grains
    let c=mix(vec3(0.028,0.185,0.24),vec3(1.0,0.64,0.31),smoothstep(0.01,0.27,grains))
    return Surface{normal:f.normal,albedo:c,particle:true,phase:phase,opacity:saturate(a)}
  }
}
material Mirror {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),rough:0.0,metal:1.0}}}
material Black {surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true}}}
sky(d){return mix(vec3(0.032,0.075,0.17),vec3(0.22,0.46,0.63),0.5+0.5*d.y)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(4.0)) radiance vec3(0.0)
  place s.Panel with Dust at transform(vec3(0.0,0.0,5.44),yaw(180deg),vec3(12.0))
  place s.Panel with Black at transform(vec3(0.0,0.0,9.0),yaw(180deg),vec3(18.0)) radiance vec3(0.0)
}
on view(_a) {
  time=f32(frame)/60.0
  phase=g
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.6435011}
  sun{dir:vec3(0.0,1.0,0.0),color:vec3(0.0),ambient:if ambient{0.32}else{0.0}}
  grade{bloom:0.22,vignette:0.48}
  let pivot=vec3(0.10*sin(1.4*time),0.086+0.071*sin(2.82*time),4.0)
  let beat=0.13-0.71*pow(0.5-0.5*cos(4.15*time),1.5)
  let trail=beat-0.045-0.035*sin(4.15*time)
  for side in 0..2 {
    let spin=if side==0 {beat}else{PI-beat}
    let lower=if side==0 {trail}else{PI-trail}
    draw Fore with Scales at transform(pivot,yaw(spin),vec3(1.82)) tint vec4(1.0)
    draw Hind with Scales at transform(pivot+vec3(0.0,0.0,0.065),yaw(lower),vec3(1.82)) tint vec4(0.0)
  }
  draw s.Panel with Velvet at transform(pivot-vec3(0.0,0.0,0.11),NO_ROTATION,vec3(1.82))
  if lamps {
    light{at:vec3(beam,6.85),radius:8.5,color:vec3(24.0,38.0,51.0)}
    light{at:vec3(-2.3,-0.46,6.5),radius:7.5,color:vec3(48.0,25.0,8.0)}
  }
  if shutter {
    draw s.Panel with Black at transform(vec3(0.35,0.0,5.83),yaw(180deg),vec3(0.63,10.0,1.0)) radiance vec3(0.0)
  }
  if hud {
    let paper=vec4(0.89,0.94,0.98,1.0)
    let glint=vec4(0.96,0.77,0.44,1.0)
    let right=hud_size().x-47.0
    text(vec2(45.0,37.0),37.0,paper,LEFT,"鳞 光")
    text(vec2(47.0,92.0),14.0,glint,LEFT,"M O T E S")
    text(vec2(right,44.0),16.0,paper,RIGHT,"散射   g = {g:.2}")
    line(vec2(right-96.0,75.0),vec2(right,75.0),1.0,vec4(0.67,0.79,0.90,0.6))
    circle(vec2(right-48.0+g*72.0,75.0),3.0,glint)
    if !run {text(vec2(right,96.0),14.0,glint,RIGHT,"已 暂 停")}
    text(vec2(46.0,657.0),16.0,paper,LEFT,"拖动移灯    滚轮调散射    P  反向    B  遮光")
    text(vec2(right,657.0),16.0,paper,RIGHT,"空格  暂停    L  灯    E  环境    R  复位    H  隐藏")
  }
}
