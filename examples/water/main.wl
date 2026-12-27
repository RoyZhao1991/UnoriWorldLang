use openSea from "std/offshore"
use swell from "std/water"
use previous from "previous.wl"
use boat from "skiff.wl"
use bank from "std/volume"
use spray from "std/spray"
use life from "../inlet/fauna.wl"
use pier from "../inlet/landing.wl"
use sound from "../inlet/sound.wl"
use basin from "std/basin" with {NX:177,NZ:121,DX:0.1,DEPTH:0.83,DAMPING:1.84,PILES:1}
use waterbody from "std/flotation"
use debris from "debris.wl"
use props from "props.wl"
use body from "std/motion"
use plume from "std/plume"
use waves from "std/waves"
use drops from "std/particles" with {CAPACITY:640}
use sparks from "std/particles" with {CAPACITY:80}
use kit from "std/stock"
use rng from "std/random"
use noise from "std/noise"
program "余烬与潮汐 · 水面研究" {tick_rate:60hz,frame_ms:16.6,triangles:1950000,lod_px:0.83}
const UP:vec3=vec3(0.0,1.0,0.0)
input vapor:f32=1.48
state veil:bool=true
state hits:i32=0
state returns:i32=0
state t:f32=0.0
state released:i32=0
state paused:bool=false
input lens:f32=1.0
input cut:f32= -1.0
input reference:bool=false
input sampling:vec2=vec2(0.78,1.0)
uniform samplingMode:vec3=vec3(0.78,1.0,0.0)
input optics:vec4=vec4(0.74,0.58,0.74,0.4)
uniform waterLook:vec4=vec4(0.74,0.58,0.74,0.4)
state weather:vec2=vec2(0.0)
input lock:bool=false
input sampan:bool=true
output seconds:f32=0.0
output rainOn:bool=false
output fogOn:bool=true
output still:bool=false
state raining:bool=false
const DESIGN:waterbody.Hull=waterbody.Hull{}
const BERTH:vec2=vec2(-0.55,2.17)
state shipState:body.Body=body.REST
state force:vec3=vec3(0.0)
input cargo:f32=0.0
input liquid:vec4=vec4(1000.0,1.0,0.0,0.0)
state transport:vec3=vec3(0.0)
uniform advection:vec3=vec3(0.0)
uniform physical:vec4=vec4(1000.0,1.0,0.0,0.0)
output hydro:vec4=vec4(0.0)
output vessel:vec4=vec4(0.0)
output wakePower:f32=0.0
output weightN:f32=0.0
output balance:vec3=vec3(0.0)
output waveSample:vec3=vec3(0.0)
state installed:bool=false
input tool:i32=0
input releaseHeight:f32=1.35
input materialDensity:f32=0.0
input shove:f32=235.0
input placement:vec2=vec2(-1.73,2.57)
state pending:i32=0
state target:vec2=vec2(0.0)
state clean:bool=false
state resume:bool=false
state previousCargo:f32=0.0
output immersed:vec4=vec4(0.0)
output contacts:vec4=vec4(0.0)
output particleCount:i32=0
output objects:i32=0
output bodyPosition:vec3=vec3(0.0)
output localDepth:f32=0.0
uniform shipFrame:vec4=vec4(0.0)
uniform inverseBoat:vec4=vec4(0.0)
fn strike(){
  if !reference && sampan{force=vec3(-shove,-0.136*shove,0.22*shove)}
}
fn requestDrop(k:i32,p:vec2){
  if !reference{
    pending=k;target=clamp(p,vec2(-6.9,-4.4),vec2(0.15,4.91))
  }
}
fn densityOf(k:i32)->f32{
  if materialDensity>0.0{return clamp(materialDensity,140.0,3600.0)}
  return if k==1{245.0}else{if k==2{540.0}else{2620.0}}
}
state heading:f32=0.007
state elev:f32=0.163
state radius:f32=9.73
state center:vec3=vec3(-2.07,0.295,-1.15)
state drag:bool=false
state origin:vec2=vec2(0.0)
state moved:bool=false
uniform clock:f32=0.0
// Same sea state on both sides, including all waterline queries.
input wave:f32=0.051
uniform steep:f32=0.051
fn water(strength:f32,props:vec4,phase:vec3)->basin.Liquid{
  return basin.Liquid{density:props.x,drag:props.y,current:props.zw,transport:phase,wind:vec2(0.81,0.32),frequency:0.63848,steepness:clamp(strength,0.0,0.15)}
}
mesh Sheet {openSea.waterMesh(basin.SIZE,basin.NX-1,basin.NZ-1)}
material Strait medium two_sided {
  displace(v){
    let move=basin.offset(v,clock,water(steep,physical,advection))
    let swellY=openSea.field(v.world.xz+move.xz,clock,steep).x
    return move+vec3(0.0,swellY,0.0)
  }
  surface(f){
    var m=basin.optics(f,clock,water(steep,physical,advection))
    m.caustics=0.49
    m.phase=0.19
    let wind=water(steep,physical,advection).wind
    let sunDir=normalize(sound.SOL)
    let look=swell.Look{transport:advection.xy,current:physical.zw,strength:steep,chop:waterLook.x,ripple:waterLook.y,clarity:waterLook.z,whitecaps:waterLook.w,multi:samplingMode.y>0.5,tiling:samplingMode.x}
    if samplingMode.z>0.5{
      let aligned=openSea.align(m,openSea.waveState(f.world.xz,clock,steep))
      return previous.surface(f,aligned,clock,wind,sunDir,look)
    }
    var result=swell.surface(f,m,clock,wind,sunDir,look)
    if shipFrame.w>0.5{
      let local=quat(inverseBoat.xyz,inverseBoat.w)*(f.world-shipFrame.xyz)
      let u=clamp(local.z/1.87,-1.0,1.0)
      let base= -0.11+0.16*u*u
      let v=saturate((local.y-base)/(0.369+0.185*u*u+0.105*u*u*u-base))
      let radius=waterbody.beam(DESIGN,u)*(0.62+0.38*v)-0.015
      if abs(local.x)<radius && abs(local.z)<1.858 && local.y>base-0.01{result.coverage=0.0}
    }
    return result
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
    let luminous=smoothstep(0.1,0.54,heat)
    let density=plume.opacity(q.x*0.24+heat*1.7,1.03)
    let falloff=waves.envelope(uv,0.085)
    return Surface{normal:f.normal,albedo:#272a2c,rough:1.0,glow:light*1.05,opacity:f.tint.w*density*falloff*(0.44+0.56*luminous)}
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
  return basin.waterline(p,t,water(wave,liquid,transport))+openSea.field(p,t,wave).x
}

on tick(dt){
  if resume{paused=false;resume=false}
  rainOn=raining;fogOn=veil;still=paused || lock
  if !paused && !lock{
    t+=dt;fire(dt)
    transport=vec3(transport.xy+dt*liquid.zw,t)
    let sea=water(wave,liquid,transport)
    if !installed && !reference{
      for vi in 0..5{
        basin.pile(vec2(0.68,4.56-f32(vi)*1.83),0.106)
        basin.pile(vec2(0.20+1.28*f32(vi),-2.32),0.106)
      }
      installed=true
    }
    if clean{
      shipState=waterbody.home(DESIGN,BERTH)
      debris.clear();basin.reset();clean=false
      previousCargo=0.0;force=vec3(0.0);pending=0
    }
    if pending>0 && !reference{
      debris.drop(pending,target,releaseHeight,surfaceHeight(target),densityOf(pending))
      pending=0
    }
    var hit=body.Impulse{}
    if !reference{
      var interaction=sea
      interaction.splash=4.6;interaction.resolveImpacts=true
      for ix in 0..debris.total(){
        let obj=debris.item(ix)
        var b=obj.rig
        if obj.kind==2{
          b=basin.floatBox(b,debris.BOX,t,dt,interaction)
        }else{
          b=basin.floatSphere(b,obj.radius,t,dt,interaction)
        }
        let surface=basin.waterline(b.pos.xz,t,interaction)
        let response=debris.advance(ix,debris.bedHeight(obj.rig.pos),shipState,sampan,b,surface,interaction.drag,dt)
        if response.kick>0.0{
          basin.push(b.pos.xz,0.41+obj.radius*0.35,response.kick,vec2(0.0),saturate(response.kick))
        }
        hit.linear+=response.hit.linear;hit.angular+=response.hit.angular
      }
      debris.pairs()
    }
    objects=debris.total()
    contacts=debris.stats()
    if objects>0{
      let obj=debris.newest()
      let b=obj.rig
      let depth=surfaceHeight(b.pos.xz)-b.pos.y
      immersed=vec4(f32(obj.kind),depth,b.velocity.y,b.mass)
      bodyPosition=b.pos;localDepth=b.pos.y-debris.bedHeight(b.pos)
    }else{immersed=vec4(0.0);bodyPosition=vec3(0.0);localDepth=0.0}
    if sampan && !reference{
      shipState.velocity+=hit.linear/shipState.mass
      shipState.spin+=shipState.rot*((conjugate(shipState.rot)*hit.angular)/shipState.inertia)
      if cargo!=previousCargo{
        let impulse=clamp((cargo-previousCargo)*0.003,-0.47,0.47)
        basin.push(shipState.pos.xz,0.88,impulse,vec2(0.0),0.0)
        previousCargo=cargo
      }
      let step=basin.floatHull(DESIGN,shipState,BERTH,cargo,force,t,dt,sea)
      shipState=step.next
      let reading=step.reading
      hydro=vec4(reading.draft,reading.liters,reading.buoyancy,reading.speed)
      vessel=vec4(shipState.pos,shipState.mass)
      wakePower=reading.wake
      weightN=shipState.mass*9.81
      balance=reading.torque
    }else{
      shipState=waterbody.home(DESIGN,BERTH)
      vessel=vec4(BERTH.x,0.11,BERTH.y,DESIGN.mass)
      hydro=vec4(0.0);wakePower=0.0;weightN=0.0;balance=vec3(0.0)
    }
    force=vec3(0.0)
    let targetWet=if raining{vec2(0.86,0.75)}else{vec2(0.0)}
    let rate=if raining{vec2(0.86,1.69)}else{vec2(0.17,0.94)}
    weather=targetWet+(weather-targetWet)*exp(-dt*rate)
    if raining{
      for j in 0..4 {
        drops.spawn(vec3(rng.between(-6.4,0.61),rng.between(2.7,5.7),rng.between(-4.3,4.5)),vec3(0.88,-7.65,0.25),rng.between(0.002,0.005),0)
      }
    }
    for i in 0..9{
      let r=0.074*scaleOf(i)
      basin.sweep(swimCenter(i,t-dt),swimCenter(i,t),r,1.0,t,dt,water(wave,liquid,transport))
      basin.sweep(swimTail(i,t-dt),swimTail(i,t),r,0.67,t,dt,water(wave,liquid,transport))
    }
    let hull=back(t)
    let prev=back(t-dt)
    // Quadrature over the actual animated hull. Scale the overlapping spheres
    // so that each represents only the volume of its own elliptical slice.
    for i in 0..15{
      let shape=life.section((f32(i)+0.5)/15.0)
      let local=vec3(shape.x,shape.y,0.0)
      basin.section(prev+local+life.bend(shape.x,t-dt),hull+local+life.bend(shape.x,t),vec2(1.0,0.0),shape.zw,4.6/15.0,t,dt,water(wave,liquid,transport))
    }
    for i in 0..8{
      let local=life.fluke((f32(i%4)+0.5)/4.0,if i<4{1.0}else{-1.0})
      basin.sweep(prev+local+life.bend(local.x,t-dt),hull+local+life.bend(local.x,t),0.097,1.0,t,dt,water(wave,liquid,transport))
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
    // Primary hits couple into the fluid. Secondary drops start next tick.
    var j=drops.count()
    while j>0{
      j-=1
      let tag=drops.get(j).tag
      let d=drops.step(j,dt,vec3(0.0,-9.81,0.0),vec3(1.42,0.0,0.31),if tag==0{0.02}else{0.18})
      let v=d.velocity
      let p=d.pos
      if basin.land(p,v,d.radius,t,dt,water(wave,liquid,transport)){
        drops.remove(j)
        if tag==1{returns+=1}
        if tag==0{hits+=1}
      }
    }
    // Same integrator, a different source, force field and lifetime.
    if rng.next()<0.58{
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
    basin.simulate(t,dt,sea)
    waveSample=vec3(basin.height(vec2(-1.5,2.0)),basin.height(vec2(-2.1,2.1)),basin.height(vec2(-2.8,1.7)))
  }
  particleCount=basin.count()
  seconds=t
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
    let ray=normalize(-dir+tan(23deg)*lens*(right*p.x+cross(dir,right)*p.y))
    if ray.y< -0.001 && eye.y>0.0{
      var spot=(eye-ray*(eye.y/ray.y)).xz
      for _i in 0..3{spot=(eye+ray*((surfaceHeight(spot)-eye.y)/ray.y)).xz}
      if abs(spot.x)<basin.SIZE.x*0.5 && abs(spot.y)<basin.SIZE.y*0.5{
        let local=conjugate(shipState.rot)*(vec3(spot.x,shipState.pos.y,spot.y)-shipState.pos)
        if tool>0{requestDrop(tool,spot)}else{if sampan && abs(local.x)<0.59 && abs(local.z)<1.85{strike()}else{if !paused && !lock{basin.push(spot,0.42,1.7,vec2(0.0),0.86)}}}
      }
    }
  }
  drag=false
}
on pointer wheel(d){radius=clamp(radius*exp(d*0.13),1.1,15.5)}
on key "Space" down{paused=!paused}
on key "KeyG" down{veil=!veil}

on start{shipState=waterbody.home(DESIGN,BERTH);for i in 0..27{t+=0.0166667;fire(0.0166667)};t=0.0}
on key "KeyU" down{resume=true}
on key "KeyP" down{strike()}
on key "KeyJ" down{requestDrop(1,placement)}
on key "KeyK" down{requestDrop(2,placement)}
on key "KeyL" down{requestDrop(3,placement)}
on key "KeyX" down{clean=true}
on key "KeyR" down{raining=!raining}
on key "Digit0" down{center=vec3(-2.8,0.07,25.5);elev=0.145;heading= -0.085;radius=7.5}
on key "Digit1" down{center=vec3(-0.065,1.03,-2.0);elev=0.118;heading=0.0;radius=9.66}
on key "Digit2" down{center=vec3(-2.05,-0.26,2.0);elev=1.09;heading=0.21;radius=3.92}
on key "Digit5" down{center=vec3(-2.05,-0.26,2.0);elev=0.025;heading=0.21;radius=3.92}
on key "Digit3" down{center=vec3(-4.11,0.52,-3.05);elev=0.19;heading=0.24;radius=6.1}
on key "Digit4" down{center=pier.PIT+UP*0.59;elev=0.24;heading=0.52;radius=2.16}
on key "Digit6" down{center=vec3(-2.07,0.295,-1.15);elev=0.163;heading=0.007;radius=9.73}
on key "Digit7" down{center=vec3(-3.5,0.41,-1.38);elev=0.037;heading=0.183;radius=5.4}
on key "Digit8" down{center=vec3(-0.34,0.3,1.82);elev=0.114;heading= -0.52;radius=4.82}
on key "Digit9" down{center=vec3(-1.09,0.10,2.15);elev=0.71;heading= -0.61;radius=5.93}
sky(d,lighting){return sound.atmosphere(d)}
on view(_a){
  shipFrame=vec4(0.0)
  clock=t
  samplingMode=vec3(sampling,if reference{1.0}else{0.0})
  waterLook=optics
  steep=wave
  physical=liquid
  advection=transport
  let vertical=if lens>1.0{2.0*atan2(tan(23deg)*lens,1.0)}else{46deg}
  boat.wetness(weather)
  let eye=center+axis()*radius
  var inside=basin.immersion(eye,t,water(wave,liquid,transport))
  if eye.z>10.0{
    let liquid=water(wave,liquid,transport)
    inside=Immersion{depth:max(0.0,surfaceHeight(eye.xz)-eye.y),absorption:liquid.absorption,scattering:liquid.scattering}
  }
  if !reference && inside.depth>0.0{
    inside.absorption=swell.absorption(optics.z)
    inside.scattering=swell.scattering(optics.z)
  }
  camera{eye:eye,immersion:inside,look:center,near:0.038,fov:vertical,range:355.0}
  sun{dir:sound.SOL,color:vec3(2.91,1.48,0.67),ambient:1.13,shadow_range:69.0,source_angle:1.36deg}
  grade{bloom:0.076,vignette:0.24,exposure:0.91,saturation:1.04}
  reflection{height:0.0}
  fog{color:#8297a3,density:0.0105,falloff:0.085,base:0.0,shafts:0.019}
  // Broad, cool work light mounted on the outside of the timber platform.
  light{at:vec3(0.38,0.38,2.34),color:vec3(1.49,3.13,3.62),radius:6.1,size:0.48}
  // The local light follows the heat of the simulated burning zone.
  let heat=plume.probe(vec2(0.46,0.23)).y+plume.probe(vec2(0.58,0.21)).y
  let power=0.69+0.39*min(2.6,heat)
  light{at:pier.PIT+UP*0.76,color:vec3(3.3,0.86,0.23)*power,radius:3.4,size:0.34}
  light{at:vec3(3.65,2.28,-4.29),color:vec3(5.18,1.82,0.49),radius:4.1,size:0.39}
  light{at:vec3(0.64,1.124,0.9),color:vec3(0.91,0.28,0.054),radius:2.11,size:0.092}
  light{at:vec3(0.18,1.03,-2.31),color:vec3(1.45,0.44,0.078),radius:2.45,size:0.08}
  if sampan{
    let bow=surfaceHeight(vec2(-0.55,3.69))
    let stern=surfaceHeight(vec2(-0.55,0.65))
    let heel=(surfaceHeight(vec2(-0.11,2.17))-surfaceHeight(vec2(-0.99,2.17)))*0.58
    let rock=axis_angle(vec3(0.0,0.0,1.0),clamp(heel,-0.08,0.08))*axis_angle(vec3(1.0,0.0,0.0),clamp((stern-bow)/3.04,-0.08,0.08))
    let pose=if reference{transform(vec3(-0.55,(bow+stern)*0.5,2.17),rock,vec3(1.0))}else{waterbody.model(DESIGN,shipState)}
    mount boat.Hull() at pose
    if !reference{
      mount boat.Bottom() at pose
      shipFrame=vec4(pose.pos,1.0)
      let inv=conjugate(pose.rot)
      inverseBoat=vec4(inv.xyz,inv.w)
      if cargo>0.0{
        let k=0.62+min(1.0,cargo/145.0)*0.34
        for j in 0..2{
          let p=vec3(0.0,0.127+k*0.14,(f32(j)-0.5)*1.12)
          mount props.Crate() at transform_mul(pose,transform(p,NO_ROTATION,vec3(k)))
        }
      }
    }
  }
  for i in 0..debris.total(){
    let object=debris.item(i)
    mount props.Floater(object.kind,object.radius) at transform(object.rig.pos,object.rig.rot,vec3(1.0))
  }
  let bill=rotation_between(vec3(0.0,0.0,1.0),axis())
  let upright=yaw(heading)
  draw kit.Panel with Flame at transform(pier.PIT+UP*0.972,upright,vec3(1.23,1.34,1.0))
  draw kit.Panel with Flame at transform(pier.PIT+UP*0.74+axis()*0.18,upright,vec3(0.89,0.83,1.0)) tint vec4(1.0,1.0,1.0,0.61)
  for i in 0..sparks.count(){
    let p=sparks.get(i)
    let h=0.011+length(p.velocity)*0.023
    draw kit.Panel with Dust at transform(p.pos,bill,vec3(2.0*p.radius,h,1.0)) tint vec4(7.9,1.36,0.18,0.81*(1.0-smoothstep(0.23,1.13,p.age)))
  }
  for i in 0..basin.mistCount(){mount spray.Reentry(basin.mistAt(i,t,water(wave,liquid,transport)),eye)}
  for i in 0..basin.count(){
    let d=basin.drop(i)
    mount spray.Splash(d.pos,d.velocity,d.radius,d.age,basin.sprayY(d,t,water(wave,liquid,transport),spray.breakTime(d.radius)))
  }
  for j in 0..drops.count(){
    let p=drops.get(j)
    mount spray.Drop(p.pos,p.velocity,p.radius,p.age)
  }
  for i in 0..9{
    let d=bearing(i,t)
    let a=-atan2(d.y,d.x)
    let q=transform(swimCenter(i,t),yaw(a),vec3(scaleOf(i)))
    let pose=vec4(d,noise.hash(213+i),swimPhase(i,t))
    draw life.Salmon with life.Flank at q tint pose
    draw life.Fins with life.Fin at q tint pose
  }
  draw life.Cetacean with life.Hide at translate(back(t)) tint vec4(0.0,0.0,0.0,t)
  // Advect expanding volumes from their emission position. The droplets
  // above remain ballistic, with their own reentry and collision events.
  if veil{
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
