use fx from "effects.wl"
use beacon from "beacon.wl"
use response from "std/response"
use mat from "../matter/surface.wl"
use matter from "std/matter"
use boat from "skiff.wl"
use cmp from "compare.wl"
use bank from "std/volume"
use spray from "std/spray"
use life from "fauna.wl"
use pier from "landing.wl"
use sound from "sound.wl"
use basin from "std/basin" with {NX:177,NZ:121,DX:0.1,DEPTH:0.83,DAMPING:1.84}
use plume from "std/plume"
use waves from "std/waves"
use drops from "std/particles" with {CAPACITY:640}
use sparks from "std/particles" with {CAPACITY:80}
use kit from "std/stock"
use rng from "std/random"
use noise from "std/noise"
program "余烬与潮汐    /    Soundings" {tick_rate:60hz,frame_ms:16.6,triangles:1800000,lod_px:0.83}
const UP:vec3=vec3(0.0,1.0,0.0)
input inspect:i32=0
input isolate:i32=0
input vbase:vec4=vec4(0.0)
input vopt:vec4=vec4(0.0)
input vlobe:vec4=vec4(0.0)
input vfinish:vec4=vec4(0.0)
input voxide:vec4=vec4(0.0)
input vbulk:vec4=vec4(0.0)
input vdamage:vec4=vec4(0.0)
input vliquid:vec4=vec4(0.0)
input vPriorOpt:vec4=vec4(0.0)
input vPriorLobe:vec4=vec4(0.0)
input vPriorFinish:vec4=vec4(0.0)
input trial:i32=0
input cycle:i32=0
input climate:vec4=vec4(-24.0,0.0,0.0,0.0)
input loadN:f32=0.0
input loadLaw:vec4=vec4(0.0)
input density:f32=520.0
input optical:bool=true
input fidelity:f32=1.0
input weatherTest:vec4=vec4(-1.0,0.0,0.0,0.0)
input correction:vec4=vec4(0.0)
state lastCycle:i32= -1
state lastTrial:i32= -1
output waxState:vec2=vec2(0.0)
output thermalState:vec4=vec4(0.0)
output mechanical:vec4=vec4(0.0)
output reaction:vec4=vec4(0.0)
output split:bool=false
output chemistry:vec4=vec4(0.0)
input vapor:f32=1.48
state veil:bool=true
state hits:i32=0
state returns:i32=0
state t:f32=0.0
state released:i32=0
state paused:bool=false
input lens:f32=1.0
input cut:f32= -1.0
material Fibrous from "木纤维"
state weather:vec4=vec4(0.0)
output history:vec4=vec4(0.0)
input woodTone:vec4=vec4(0.0)
input woodDetail:vec4=vec4(0.0)
input woodFinish:vec4=vec4(0.0)
input filmLevel:f32=0.0
input wetting:f32=0.0
input lock:bool=false
input sampan:bool=false
output seconds:f32=0.0
output rainOn:bool=false
output fogOn:bool=true
output still:bool=false
state raining:bool=false
state heading:f32=0.0
state elev:f32=0.118
state radius:f32=9.66
state center:vec3=vec3(-0.065,1.03,-2.0)
state drag:bool=false
state origin:vec2=vec2(0.0)
state moved:bool=false
uniform clock:f32=0.0
const SEA:basin.Liquid=basin.Liquid{wind:vec2(0.81,0.32),frequency:0.63848,steepness:0.051}
mesh Sheet {waves.patchXZ(basin.SIZE,basin.NX-1,basin.NZ-1,24,23.0,0.62)}
material Strait medium two_sided {
  displace(v){
    return basin.offset(v,clock,SEA)*(1.0-0.985*fx.thermal.x)
  }
  surface(f){
    var m=basin.optics(f,clock,SEA)
    m.caustics=0.49
    m.phase=0.19
    return fx.sea(f,m)
  }
}
material Flame blend two_sided {
  surface(f){
    let uv=vec2(if f.tint.w<0.9{1.0-f.uv.x}else{f.uv.x},1.0-f.uv.y)
    let v=noise.fbm2(uv*vec2(16.0,9.0)-vec2(0.0,clock*2.91),3)
    let u=noise.fbm2(uv*vec2(21.0,9.0)+vec2(42.0,-clock*1.5),2)
    let q=plume.read(uv+(vec2(v,u)-vec2(0.5))*0.129)
    let heat=q.y*(0.87+0.41*u)
    let light=plume.radiance(heat*0.92)
    let luminous=smoothstep(0.1,0.54,heat)*fx.burn.x
    let density=plume.opacity(q.x*0.24+heat*1.7,1.03)
    let falloff=waves.envelope(uv,0.085)
    return Surface{normal:f.normal,albedo:#272a2c,rough:1.0,glow:light*1.05,opacity:f.tint.w*density*falloff*fx.burn.x*(0.44+0.56*luminous)}
  }
}
material Dust blend two_sided{
  surface(f){
    let r=length(f.uv*2.0-vec2(1.0))
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:f.tint.xyz,opacity:f.tint.w*(1.0-smoothstep(0.01,1.0,r))}
  }
}
world{
  mount sound.Shore()
  mount pier.Landing()
  mount pier.Winch() at Transform{pos:vec3(0.971,0.462,3.69),rot:yaw(-0.78)}
  place Sheet with Strait at translate(vec3(0.0))
}
fn fire(dt:f32){
  for i in 0..6{
    let q=f32(i)/5.0
    let a=t*9.0+18.7*q
    let x=0.335+q*0.33+0.022*cos(a)
    let temp=0.72+0.23*cos(1.4*a)+0.19*sin(t*18.4+q*9.0)
    let v=vec2(0.141*sin(0.89*a),0.56+0.32*cos(a*1.1))
    plume.inject(vec2(x,0.083+0.01*cos(a)),vec2(0.036,0.064),v,vec3(0.021,0.34,0.43)*temp)
  }
  plume.advance(dt,vec2(0.058+0.094*sin(t*1.5),0.14),3.81,2.01,4.76,5.87)
}
fn back(u:f32)->vec3 {
  return vec3(-4.11+1.08*sin(u*0.56),-0.73+0.54*cos((u-0.91)*1.12),-3.05+0.36*cos(u*0.56))
}
fn school(i:i32,u:f32)->vec2 {
  let a=u*(0.54+0.042*cos(f32(i)))+f32(i)*1.64
  return vec2(-2.01+1.45*cos(a)+0.36*cos(f32(i)*3.2),2.02+0.87*sin(a)+0.29*sin(f32(i)*3.5))
}
// Draw and contact use the same path, scale and phase.
fn scaleOf(i:i32)->f32{return 0.84+0.36*noise.hash(i)}
fn swimCenter(i:i32,u:f32)->vec3{
  let x=school(i,u)
  return vec3(x.x,-0.23+0.065*sin(u*2.0+f32(i)),x.y)
}
fn bearing(i:i32,u:f32)->vec2{return normalize(school(i,u)-school(i,u-0.05))}
fn swimPhase(i:i32,u:f32)->f32{return f32(i)+u*10.0+1.78}
fn swimTail(i:i32,u:f32)->vec3{
  let dir=bearing(i,u)
  let scale=scaleOf(i)
  let phase=swimPhase(i,u)
  let x= -0.28
  let push=life.flex(x,phase)
  return swimCenter(i,u)+vec3(dir.x*x*scale-dir.y*push,0.0,dir.y*x*scale+dir.x*push)
}
fn surfaceHeight(p:vec2)->f32{
  return basin.waterline(p,t,SEA)
}

on tick(dt){
  if cycle!=lastCycle || trial!=lastTrial{
    fx.reset();lastCycle=cycle;lastTrial=trial
  }
  if !paused && !lock{
    fx.update(trial,climate,loadN,loadLaw,density,max(weather.x,wetting),dt)
    if fx.impact==1.0{basin.push(vec2(-0.55,2.17),0.64,0.78,vec2(0.0),0.34)}
  }
  let basinPhase=response.phase(fx.Fluid_law,fx.basinTile,0.101325)
  waxState=vec2(response.phase(fx.Wax_law,fx.wick,0.101325).celsius,fx.melt)
  thermalState=vec4(basinPhase.celsius,fx.ice,response.phase(fx.Fuel_law,fx.timber,0.101325).celsius,response.phase(fx.Vessel_law,fx.pan,0.101325).celsius)
  mechanical=vec4(fx.test.bend,fx.test.stress,fx.test.damage,fx.subsidence)
  split=fx.test.split
  reaction=vec4(fx.power,fx.timber.consumed,fx.timber.vapor,fx.timber.water)
  chemistry=vec4(fx.oxidation.z,fx.oxidation.y,fx.snow,fx.flow)
  if trial==4 && weatherTest.x>=0.0{
    chemistry=vec4(weatherTest.xy,fx.snow,fx.flow)
    fx.exposeMetals(weatherTest)
  }
  seconds=t;rainOn=raining;fogOn=veil;still=paused || lock
  if !paused && !lock{
    t+=dt;if fx.power>0.015{fire(dt)}
    weather=matter.advance(Fibrous_spec,weather,if raining{1.0}else{0.0},0.0,dt)
    history=weather
    if raining{
      for j in 0..4 {
        drops.spawn(vec3(rng.between(-6.4,0.61),rng.between(2.7,5.7),rng.between(-4.3,4.5)),vec3(0.88,-7.65,0.25),rng.between(0.002,0.005),0)
      }
    }
    if fx.ice<0.65{
    for i in 0..9{
      let r=0.074*scaleOf(i)
      basin.sweep(swimCenter(i,t-dt),swimCenter(i,t),r,1.0,t,dt,SEA)
      basin.sweep(swimTail(i,t-dt),swimTail(i,t),r,0.67,t,dt,SEA)
    }
    let hull=back(t)
    let prev=back(t-dt)
    // Quadrature over the actual animated hull. Scale the overlapping spheres
    // so that each represents only the volume of its own elliptical slice.
    for i in 0..15{
      let shape=life.section((f32(i)+0.5)/15.0)
      let local=vec3(shape.x,shape.y,0.0)
      basin.section(prev+local+life.bend(shape.x,t-dt),hull+local+life.bend(shape.x,t),vec2(1.0,0.0),shape.zw,4.6/15.0,t,dt,SEA)
    }
    for i in 0..8{
      let local=life.fluke((f32(i%4)+0.5)/4.0,if i<4{1.0}else{-1.0})
      basin.sweep(prev+local+life.bend(local.x,t-dt),hull+local+life.bend(local.x,t),0.097,1.0,t,dt,SEA)
    }
    let vent=hull+vec3(0.91,0.619,0.0)
    if vent.y>surfaceHeight(vent.xz){
      let phase=fract(t/5.61)*5.61
      if phase>0.24 && phase<1.18{
        let power=sin((phase-0.18)*2.344)
        for j in 0..5{
          let a=rng.between(-3.14,3.14)
          let v=rng.between(0.04,1.3)
          let k=power*rng.between(3.8,6.5)
          if drops.spawn(vent,vec3(v*cos(a)+0.21,1.76+k,v*sin(a)),rng.between(0.004,0.013),1){released+=1}
        }
      }
    }
    }
    // Primary hits couple into the fluid. Secondary drops start next tick.
    var j=drops.count()
    while j>0{
      j-=1
      let tag=drops.get(j).tag
      let d=drops.step(j,dt,vec3(0.0,-9.81,0.0),vec3(1.42,0.0,0.31),if tag==0{0.02}else{0.18})
      let v=d.velocity
      let p=d.pos
      if basin.land(p,v,d.radius,t,dt,SEA){
        drops.remove(j)
        if tag==1{returns+=1}
        if tag==0{hits+=1}
      }
    }
    // Same integrator, a different source, force field and lifetime.
    if rng.next()<0.58*fx.power{
      let offset=vec3(rng.between(-0.18,0.18),0.41,rng.between(-0.11,0.11))
      let speed=vec3(rng.between(-0.35,0.35),rng.between(0.65,1.65),0.0)
      sparks.spawn(pier.PIT+offset,speed,rng.between(0.002,0.007),0)
    }
    var k=sparks.count()
    while k>0{
      k-=1
      let d=sparks.step(k,dt,vec3(0.0,-0.82,0.0),vec3(0.23,0.54,0.04),1.2)
      if d.age>1.13{sparks.remove(k)}
    }
    if fx.ice<0.995{basin.simulate(t,dt,SEA)}
  }
}
fn axis()->vec3{return vec3(sin(heading)*cos(elev),sin(elev),cos(heading)*cos(elev))}
on pointer down(p,_b){drag=true;moved=false;origin=p}
on pointer move(p,d){
  if drag && (moved || length(p-origin)>0.006){
    moved=true;heading-=3.4*d.x;elev=clamp(elev+d.y*2.4,-1.52,1.52)
  }
}
on pointer up(p,_b){
  if drag && !moved{
    let dir=axis()
    let right=normalize(cross(vec3(0.0,1.0,0.0),dir))
    let eye=center+dir*radius
    let ray=-dir+tan(23deg)*lens*(right*p.x+cross(dir,right)*p.y)
    if ray.y< -0.001{basin.push((eye-ray*(eye.y/ray.y)).xz,0.42,1.7,vec2(0.0),0.86)}
  }
  drag=false
}
on pointer wheel(d){radius=clamp(radius*exp(d*0.13),1.1,15.5)}
on key "Space" down{paused=!paused}
on key "KeyG" down{veil=!veil}

on start{for i in 0..27{t+=0.0166667;fire(0.0166667)};t=0.0}
on key "KeyR" down{raining=!raining}
on key "KeyJ" down{center=vec3(-0.57,0.248,2.17);elev=0.43;heading= -0.41;radius=1.96}
on key "KeyL" down{center=beacon.POINT+UP*0.35;elev=0.235;heading= -0.53;radius=1.39}
on key "KeyM" down{center=beacon.POINT+UP*0.537;elev=0.26;heading= -0.72;radius=0.618}
on key "KeyI" down{center=vec3(-0.81,0.79,0.42);elev=0.274;heading= -0.71;radius=6.29}
on key "Digit1" down{center=vec3(-0.065,1.03,-2.0);elev=0.118;heading=0.0;radius=9.66}
on key "Digit2" down{center=vec3(-2.05,-0.26,2.0);elev=1.09;heading=0.21;radius=3.92}
on key "Digit5" down{center=vec3(-2.05,-0.26,2.0);elev=0.025;heading=0.21;radius=3.92}
on key "Digit3" down{center=vec3(-4.11,0.52,-3.05);elev=0.19;heading=0.24;radius=6.1}
on key "Digit4" down{center=pier.PIT+UP*0.59;elev=0.24;heading=0.52;radius=2.16}
on key "Digit6" down{center=vec3(1.86,0.79,3.37);elev=0.39;heading=0.19;radius=2.93}
on key "Digit7" down{center=vec3(-11.29,2.8,0.11);elev=0.01;heading=0.79;radius=3.5}
on key "Digit8" down{center=vec3(2.69,1.38,-4.87);elev=0.117;heading= -0.23;radius=3.71}
on key "Digit9" down{center=vec3(-0.47,0.34,2.23);elev=0.445;heading= -0.9;radius=4.23}
sky(d,lighting){return sound.atmosphere(d)}
on view(_a){
  clock=t
  fx.sync(clamp(climate.z,0.0,1.0),sampan,trial,optical,fidelity,correction)
  let examine=trial==5 && inspect>0
  cmp.restrictPlate=examine
  beacon.route=if examine{inspect}else{0}
  beacon.keyLight=if isolate>0{4.0}else{0.0}
  if examine{fx.tune=vec4(0.0)}
  beacon.vbase=vbase
  beacon.vopt=vopt
  beacon.vlobe=vlobe
  beacon.vfinish=vfinish
  beacon.voxide=voxide
  beacon.vbulk=vbulk
  beacon.vdamage=vdamage
  beacon.vliquid=vliquid
  beacon.vPriorOpt=vPriorOpt
  beacon.vPriorLobe=vPriorLobe
  beacon.vPriorFinish=vPriorFinish
  if trial==4 && weatherTest.x>=0.0{
    fx.patina=weatherTest.x;fx.wetCopper=weatherTest.y;fx.rust=weatherTest.z
  }
  let vertical=if lens>1.0{2.0*atan2(tan(23deg)*lens,1.0)}else{46deg}
  mat.configure(woodTone,woodFinish,woodDetail)
  cmp.set(axis(),tan(vertical*0.5)*hud_size().x/720.0,cut,max(weather.x,wetting),max(weather.y,filmLevel))
  let eye=center+axis()*radius
  camera{eye:eye,immersion:basin.immersion(eye,t,SEA),look:center,near:0.038,fov:vertical,range:355.0}
  sun{dir:sound.SOL,color:mix(vec3(2.91,1.48,0.67),vec3(1.17,1.42,1.84),fx.snow),ambient:1.13,shadow_range:69.0,source_angle:1.36deg}
  grade{bloom:0.076,vignette:0.24,exposure:0.91,saturation:1.04}
  reflection{height:0.0}
  fog{color:mix(#8297a3,#aecfe4,fx.snow),density:0.0105+0.012*fx.snow,falloff:0.085,base:0.0,shafts:0.019}
  // Broad, cool work light mounted on the outside of the timber platform.
  light{at:vec3(0.38,0.38,2.34),color:vec3(1.49,3.13,3.62),radius:6.1,size:0.48}
  // The local light follows the heat of the simulated burning zone.
  let heat=plume.probe(vec2(0.46,0.23)).y+plume.probe(vec2(0.58,0.21)).y
  let power=(0.69+0.39*min(2.6,heat))*fx.power
  light{at:pier.PIT+UP*0.76,color:vec3(3.3,0.86,0.23)*power,radius:3.4,size:0.34}
  light{at:vec3(3.65,2.28,-4.29),color:vec3(5.18,1.82,0.49),radius:4.1,size:0.39}
  light{at:vec3(0.64,1.124,0.9),color:vec3(0.91,0.28,0.054),radius:2.11,size:0.092}
  light{at:vec3(0.18,1.03,-2.31),color:vec3(1.45,0.44,0.078),radius:2.45,size:0.08}
  if sampan{
    let bow=surfaceHeight(vec2(-0.55,3.69))
    let stern=surfaceHeight(vec2(-0.55,0.65))
    let heel=(surfaceHeight(vec2(-0.11,2.17))-surfaceHeight(vec2(-0.99,2.17)))*0.58
    let rock=axis_angle(vec3(0.0,0.0,1.0),clamp(heel,-0.08,0.08))*axis_angle(vec3(1.0,0.0,0.0),clamp((stern-bow)/3.04,-0.08,0.08))
    let floated=transform(vec3(-0.55,(bow+stern)*0.5*(1.0-fx.ice)-fx.subsidence,2.17),quat_normalize(quat(rock.xyz*(1.0-fx.ice),rock.w)),vec3(1.0))
    mount boat.Hull(trial==3) at floated
    if trial==3{mount boat.Load(loadN,min(0.178,fx.test.bend),if fx.test.split{1.0-smoothstep(0.01,0.91,fx.impact)}else{0.0}) at floated}
  }
  if trial==4 || examine{
    mount beacon.Lamp(t,fx.melt,climate.z>0.5,if examine && isolate!=0{inspect}else{0}) at translate(beacon.POINT)
    // Narrow cool grazing light on the opposite side from the brazier.
    light{at:beacon.POINT+vec3(0.46,1.05,0.72),color:vec3(1.98,2.75,3.1),radius:1.48,size:0.23}
    light{at:beacon.POINT+vec3(0.38,1.48,-0.11),color:vec3(0.45,0.53,0.57),radius:1.46,size:0.16}
    light{at:beacon.POINT+UP*0.36,color:vec3(2.37,1.14,0.32)*climate.z*(1.0+0.11*sin(t*13.4)),radius:1.34,size:0.066}
  }
  let bill=rotation_between(vec3(0.0,0.0,1.0),axis())
  let upright=yaw(heading)
  if trial==1 && climate.x<0.0{
    let countSnow=if fidelity<0.51{90}else{290}
    for i in 0..countSnow{
      let u=noise.hash(i*79+2)
      let w=noise.hash(i+13)
      let r=0.0031+0.009*u
      let p=eye-axis()*(1.0+7.1*w)+vec3(11.0*noise.hash(i*151+9)-5.5+0.4*sin(t+u*31.0),fract(u*13.3-t*(0.127+0.036*w))*6.0-3.0,7.0*noise.hash(i*167+8)-3.5+0.21*cos(t+u*51.0))
      if p.y>0.0{draw kit.Panel with Dust at transform(p,bill,vec3(r,r,1.0)) tint vec4(1.4,1.6,1.78,0.68)}
    }
  }
  if trial==2 && climate.y>0.005{
    for j in 0..42{
      let u=fract(t*1.9+noise.hash(83+j))
      let p=pier.PIT+vec3(-0.69+0.63*u+0.14*noise.hash(j+210),1.56-0.33*u-0.86*u*u,0.12*(noise.hash(j+6)-0.5))
      mount spray.Drop(p,vec3(1.2,-1.3-u*2.1,0.0),0.0096,0.0)
    }
  }
  if trial==2 && fx.flow>0.004{
    for j in 0..4{
      let u=fract(t*0.63+f32(j)*0.25)
      let reach=0.22+u*0.47
      bank.render(bank.Region{center:pier.PIT+vec3(0.18*u,0.51+u*1.36,0.1*u),size:vec3(reach,reach*1.26,reach),ellipsoid:true,density:fx.flow*(1.0-u)*12.0,edge:0.38*reach,scale:0.18,seed:j*63,coverage:0.72,wind:vec3(0.14,0.29,0.0),phase:0.31,steps:10},u)
    }
  }
  if fx.power>0.005{
  draw kit.Panel with Flame at transform(pier.PIT+UP*0.972,upright,vec3(1.23,1.34,1.0))
  draw kit.Panel with Flame at transform(pier.PIT+UP*0.74+axis()*0.18,upright,vec3(0.89,0.83,1.0)) tint vec4(1.0,1.0,1.0,0.61)
  }
  for i in 0..sparks.count(){
    let p=sparks.get(i)
    let h=0.011+length(p.velocity)*0.023
    draw kit.Panel with Dust at transform(p.pos,bill,vec3(2.0*p.radius,h,1.0)) tint vec4(7.9,1.36,0.18,0.81*(1.0-smoothstep(0.23,1.13,p.age)))
  }
  if fx.ice<0.6{
  for i in 0..basin.mistCount(){mount spray.Reentry(basin.mistAt(i,t,SEA),eye)}
  for i in 0..basin.count(){
    let d=basin.drop(i)
    mount spray.Splash(d.pos,d.velocity,d.radius,d.age,basin.sprayY(d,t,SEA,spray.breakTime(d.radius)))
  }
  }
  for j in 0..drops.count(){
    let p=drops.get(j)
    mount spray.Drop(p.pos,p.velocity,p.radius,p.age)
  }
  if fx.ice<0.985{
  for i in 0..9{
    let d=bearing(i,t)
    let a=-atan2(d.y,d.x)
    let q=transform(swimCenter(i,t),yaw(a),vec3(scaleOf(i)))
    let pose=vec4(d,noise.hash(213+i),swimPhase(i,t))
    draw life.Salmon with life.Flank at q tint pose
    draw life.Fins with life.Fin at q tint pose
  }
  draw life.Cetacean with life.Hide at translate(back(t)) tint vec4(0.0,0.0,0.0,t)
  }
  // Advect expanding volumes from their emission position. The droplets
  // above remain ballistic, with their own reentry and collision events.
  if veil && fx.ice<0.65 && fidelity>0.18{
    for j in 0..5{
      let delay=f32(j)*0.21+0.18
      let age=fract((t-delay)/5.61)*5.61
      if t>delay && age<1.84{
        let width=0.21+1.38*age
        let y=(1.0-exp(-age*2.21))*(1.68+0.84*noise.hash(j*119))
        let p=back(t-age)+vec3(0.91+age*age*0.65,0.616+y,0.13*age*sin(f32(j)*3.14+0.5))
        let amount=vapor*smoothstep(0.0,0.09,age)*(1.0-smoothstep(0.42,1.84,age))/width
        bank.render(bank.Region{center:p,size:vec3(width,0.55+0.91*width,width*0.82),
          ellipsoid:true,density:amount,edge:0.5*width,scale:0.39*width,seed:49+j,coverage:0.48,
          wind:vec3(0.22,0.11,0.035),phase:0.42,steps:12},age)
      }
    }
  }
}
