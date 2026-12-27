use bank from "std/volume"
use spray from "std/spray"
use m from "std/motion"
use pool from "std/basin" with {NX:137,NZ:99,DX:0.068,DEPTH:0.95,DAMPING:1.42,SPRAY:384}
use waves from "std/waves"
use path from "glyph.wl"
use form from "std/form"
use shapes from "../shared/shapes.wl"
use n from "std/noise"
use stock from "std/stock"

program "合流    /    Confluence" {tick_rate:60hz,frame_ms:16.6,triangles:860000}
const UP:vec3=vec3(0.0,1.0,0.0)
const W:pool.Liquid=pool.Liquid{frequency:0.92,wind:vec2(0.92,0.4),current:vec2(0.126,0.031),
  steepness:0.038,turbidity:0.75,absorption:vec3(1.93,0.63,0.49),scattering:vec3(0.016,0.069,0.093)}
const SIZE:vec3=vec3(1.56,0.36,0.62)
const R:f32=0.36
const ZERO:m.Point=m.Point{pos:vec3(0.0)}
const SUN:vec3=vec3(0.395,0.044,-0.917)
input fogStrength:f32=1.05
input clumps:f32=0.39
input patchSize:f32=0.98
input softness:f32=1.15
input driftSpeed:f32=0.38
input heightLoss:f32=0.4
input fogWidth:f32=13.0
input fogHeight:f32=2.3
input fogDepth:f32=4.1
input fogX:f32=-1.2
input fogY:f32=0.42
input fogZ:f32=-2.7
input roundFog:bool=true
input moteFraction:f32=0.0
input contrast:f32=1.0
state veil:bool=true
state cloud:[m.Point;path.COUNT]=[ZERO;path.COUNT]
state ball:m.Body=m.REST
state beam:m.Body=m.REST
state mode:i32=1
state clock:f32=0.0
state t:f32=0.0
state pause:bool=false
state slow:bool=false
state effects:i32=3
state lamps:bool=false
state labels:bool=true
state angle:f32=0.0
state pitch:f32=0.105
state range:f32=7.2
state dragging:bool=false
state weight:f32=0.0
uniform showFoam:f32=1.0
uniform phaseTime:f32=0.0

mesh Water{waves.patchXZ(pool.SIZE,pool.NX-1,pool.NZ-1,21,44.0,0.6)}
material Pond medium two_sided {
  displace(v){return pool.offset(v,phaseTime,W)}
  surface(f){
    var water=pool.optics(f,phaseTime,W)
    water.foam*=showFoam
    return water
  }
}
mesh Orb{shapes.ball(vec3(0.0),1.0,56,0.0,0.0);seal()}
mesh Bead{shapes.ball(vec3(0.0),1.0,10,0.0,0.0);seal()}
mesh Wood{form.bezel(translate(vec3(0.0)),SIZE*0.5,0.044,0.013,4);seal()}
material Copper{
  surface(f){
    let k=n.value3(f.local*5.0)
    return Surface{normal:f.normal,metal:0.94,albedo:mix(#be583b,#ffac6e,k),rough:0.21+0.07*k,clearcoat:0.41}
  }
}
material Cedar{
  surface(f){
    let p=f.local
    let rings=length(p.yz+vec2(0.16,0.32)+0.052*vec2(n.value3(p*2.0),n.value3(p*5.0)))
    let grain=n.value2(vec2(p.x*4.6,rings*286.0))
    let k=0.39+0.19*cos(263.0*rings)+0.39*grain
    return Surface{normal:f.normal,albedo:mix(#442218,#dd9053,k),rough:0.44,clearcoat:0.61}
  }
}
material ThinFilm medium {
  surface(f){
    return Medium{normal:f.normal,rough:0.07,thickness:0.033,absorption:vec3(18.0,2.0,1.75),scattering:vec3(1.9,17.0,26.0),phase:0.61}
  }
}
material Glint blend two_sided{
  surface(f){
    let r=length(f.uv-vec2(0.5))
    return Surface{albedo:vec3(0.0),normal:f.normal,glow:f.tint.xyz,opacity:f.tint.w*(1.0-smoothstep(0.0,0.5,r))}
  }
}
// The waterline cuts a finite, irregular shelf. Its depth and reflection
// come from the same triangles, including at a grazing view.
mesh Bank{
  let count=416
  for j in 0..15{
    let z= -20.0-2.8*f32(j)
    for i in 0..count+1{
      let u=f32(i)*2.0/f32(count)-1.0
      let x=u*55.0
      let reach=n.fbm2(vec2(x*0.061,1.38),4)
      let inlet=smoothstep(-0.62,0.48,u)
      let shore= -19.0-20.0*reach-23.0*inlet
      let rise=smoothstep(-1.0,9.0,shore-z)
      let crag=n.fbm2(vec2(x,z)*vec2(0.44,0.24),4)
      let ridge=0.64+0.72*reach+0.76*crag+0.22*n.hash(i+count*j)
      let height=rise*ridge*(1.0-0.8*inlet)-0.72+0.68*(crag-0.45)
      let k=vert(vec3(x,height,z))
      if i>0 && j>0{quad(k-count-2,k-count-1,k,k-1)}
    }
  }
}
material Stone{
  surface(f){
    let p=f.world
    let grain=n.value3(p*3.7)*smoothstep(0.0,0.28,p.y)
    return Surface{normal:f.normal,albedo:mix(#23313b,#536357,grain),rough:0.98,ior:1.07}
  }
}
world{
  place Water with Pond at translate(vec3(0.0))
  place Bank with Stone at translate(vec3(0.0))
}

sky(d,lighting){
  let h=max(0.0,d.y)
  let s=saturate(dot(d,normalize(SUN)))
  let q=vec2(d.x,d.z)
  let haze=exp(-h*10.0)
  let clouds=n.fbm2(q/max(0.07,h+0.062)*vec2(0.7,1.5),5)
  let sky=mix(#425d80,#859eb1,haze*(0.65+0.45*clouds))+#ffad71*((haze*1.81+clouds*0.8)*pow(s,39.0)+2.15*pow(s,292.0)+27.0*smoothstep(0.999945,0.999969,s))
  var color=sky
  for i in 0..3{
    let k=f32(i)
    let grain=n.fbm2(q*(4.5+2.1*k)+vec2(k*3.71),6)
    let ridge=grain*(0.43-0.12*k)*(0.13+min(0.63,abs(d.x-0.395)))
    let rocks=mix(#182632,#607999,(1.0-k*0.43)*(0.46+0.36*exp(-h*28.0)))+#da8052*((0.97-0.36*k)*pow(s,53.0))
    let slope=n.value2(q*271.0+vec2(4.7*k,h*174.0))
    let air=smoothstep(0.0,0.035,ridge-h)
    let fall=1.0+(slope-0.5)*0.18*air
    color=mix(rocks*fall,color,smoothstep(ridge-0.001,ridge+0.001,h+0.004*(slope-0.5)))
  }
  // Ground bounce and aerial perspective share the same horizon
  // in the reflection probe and the directly visible background.
  let glow=pow(s,19.0)
  let air=mix(#8098b0,#ffc78c,glow)
  let mist=0.18*exp(-h*36.0)
  let land=mix(color,air,mist)
  return mix(mix(#1a303a,#644435,glow),land,smoothstep(-0.19,0.0,d.y))
}
fn reset(next:i32){
  mode=next;t=0.0;pause=false;weight=0.0
  if mode==2{
    // Sealed hollow shell. Density is mass per external volume.
    ball=m.sphere(vec3(-1.29,2.25,0.17),R,550.0)
    ball.velocity=vec3(0.56,-0.55,0.12)
    beam=m.box(vec3(1.01,2.82,0.0),SIZE,640.0)
    beam.rot=axis_angle(vec3(0.0,0.0,1.0),-0.46)
    beam.spin=vec3(0.24,0.31,0.23)
  }else{
    for i in 0..path.COUNT{
      let u=path.point(i,0.0)
      let xz=vec2(u.x*2.2+(n.hash(i)-0.5)*1.1,1.8*(n.hash(i+299)-0.5))
      cloud[i]=m.Point{pos:vec3(xz.x,pool.waterline(xz,clock,W)+0.026,xz.y)}
    }
  }
}
fn target(i:i32,time:f32)->vec3{
  let xy=path.point(i,time*8.0)*2.22
  let bend=sin(time*2.6+xy.x*4.0+xy.y*1.21)
  return vec3(xy.x,1.59+xy.y,0.156*bend)
}
fn replay(next:i32){pool.reset();clock=0.0;reset(next)}
on start{replay(1)}
on key "Digit1" down{replay(1)}
on key "Digit2" down{replay(2)}
on key "Digit3" down{replay(3)}
on key "Space" down{pause=!pause}
on key "KeyG" down{veil=!veil}
on key "KeyH" down{labels=!labels}
on key "KeyR" down{replay(mode)}
on key "KeyS" down{slow=!slow}
on key "KeyF" down{effects=(effects+1)%4}
on key "KeyL" down{lamps=!lamps}
on pointer down(_p,_b){dragging=true}
on pointer move(_p,d){if dragging{angle-=d.x*3.3;pitch=clamp(pitch+d.y*2.6,-1.46,1.46)}}
on pointer up(_p,_b){dragging=false}
on pointer wheel(d){range=clamp(range*exp(0.1*d),2.0,13.0)}
on tick(step){
  if !pause{
    let dt=if slow{step*0.25}else{step}
    clock+=dt;t+=dt
    if mode==2{
      if t>14.0{reset(mode)}
      ball=pool.floatSphere(ball,R,clock,dt,W)
      beam=pool.floatBox(beam,SIZE,clock,dt,W)
    }else{
      if t>=9.0{reset(mode)}
      weight=(0.76*smoothstep(0.0,1.76,t)+0.24*smoothstep(3.74,4.9,t))*(1.0-smoothstep(5.94,6.32,t))
      for i in 0..path.COUNT{
        let a=n.hash(i+877)
        let tau=t-0.43*a*(1.0-smoothstep(0.68,2.3,t))
        let mark=target(i,tau)
        let v=(mark-target(i,tau-dt))/dt
        let pull=weight*smoothstep(0.0,0.49,tau)
        let g=if mode==1{-9.81}else{1.23}
        let flutter=(1.0-pull)*sin(6.7*tau+a*TAU)
        let force=vec3(0.74*flutter,g,2.56*flutter)
        let old=cloud[i]
        var pt=m.guide(old,mark,v,force,pull,6.5,dt)
        if mode==1 && pt.pos.y<0.19{
          let h=pool.waterline(pt.pos.xz,clock,W)
          if pt.pos.y<=h{
            if old.pos.y>h && old.velocity.y< -0.58{
              pool.push(pt.pos.xz,0.083,-0.0017*old.velocity.y,vec2(0.0),0.29)
            }
            pt.pos.y=h
            pt.velocity=vec3(W.current.x,0.0,W.current.y)
          }
        }
        cloud[i]=pt
      }
    }
    pool.simulate(clock,dt,W)
  }
}
on view(_a){
  phaseTime=clock
  showFoam=if effects>0{1.0}else{0.0}
  let center=vec3(0.0,if mode==2{0.67}else{1.31},0.0)
  let axis=vec3(sin(angle)*cos(pitch),sin(pitch),cos(angle)*cos(pitch))
  let bill=rotation_between(vec3(0.0,0.0,1.0),axis)
  camera{eye:center+range*axis,immersion:pool.immersion(center+range*axis,clock,W),look:center,fov:34deg,near:0.025,range:270.0}
  sun{dir:SUN,color:vec3(3.06,1.82,1.12),ambient:1.02,source_angle:0.85deg,shadow_range:24.0}
  fog{color:#586271,density:0.0015,falloff:0.28,base:0.0}
  if veil{
    let air=bank.Region{center:vec3(fogX,fogY,fogZ),size:vec3(fogWidth,fogHeight,fogDepth),
      density:fogStrength,coverage:clumps,variation:contrast,scale:patchSize,wind:vec3(driftSpeed,0.0,driftSpeed*0.31),
      edge:softness,falloff:heightLoss,ellipsoid:roundFog,phase:0.4,ambient:0.21,sunlight:0.29,seed:75,steps:24}
    bank.render(air,clock)
    if moteFraction>0.0{
      for j in 0..i32(720.0*clamp(moteFraction,0.0,1.0)){
        let p=bank.candidate(air,j,clock)
        let w=bank.mask(air,p,clock)
        if w>0.01{draw stock.Panel with Glint at transform(p,bill,vec3(0.062)) tint vec4(4.0,2.1,0.72,w)}
      }
    }
  }
  grade{bloom:0.088,vignette:0.29,exposure:0.92,saturation:1.04}
  reflection{height:0.0}
  if lamps || mode!=2{
    light{at:vec3(0.19+1.65*sin(clock*1.69),1.49,-1.68),color:vec3(2.4,4.89,5.31),radius:5.0,size:0.38}
    light{at:vec3(2.31,2.17,1.56),color:vec3(3.76,6.39,8.82),radius:5.9,size:0.21}
    light{at:vec3(-2.6,1.64,1.69),color:vec3(6.7,4.97,3.63),radius:5.0,size:0.19}
  }
  if mode==2{
    draw Orb with Copper at transform(ball.pos,ball.rot,vec3(R))
    draw Wood with Cedar at transform(beam.pos,beam.rot,vec3(1.0))
  }else{
    for i in 0..path.COUNT{
      let p=cloud[i]
      let k=n.hash(i)
      if mode==1{
        if t>6.3 && p.velocity.y==0.0{continue}
        let r=0.014+0.006*k+0.0024*sin(f32(i)*0.51+t*3.0)
        let gap=cloud[path.next(i)].pos-p.pos
        let weld=(1.0-smoothstep(0.048,0.14,length(gap)))*smoothstep(0.0,0.66,weight)
        let run=gap*weld
        let direction=run+p.velocity*((1.0-weld)*0.006)
        let rot=rotation_between(UP,normalize(direction+UP*0.000001))
        let h=r+0.62*length(run)+min(0.031,length(p.velocity)*0.004)*(1.0-weld)
        draw Bead with ThinFilm at transform(p.pos+0.5*run,rot,vec3(r,h,r))
      }else{
        let c=mix(vec3(5.2,1.76,0.44),vec3(0.74,3.21,4.32),k)
        draw stock.Panel with Glint at transform(p.pos,bill,vec3(0.032+0.049*k)) tint vec4(c,0.92)
      }
    }
  }
  if effects==3{
    for i in 0..pool.mistCount(){mount spray.Reentry(pool.mistAt(i,clock,W),center+range*axis)}
  }
  if effects>=2{
    for i in 0..pool.count(){
      let d=pool.drop(i)
      let y=pool.sprayY(d,clock,W,spray.breakTime(d.radius))
      if effects==2{mount spray.Sheet(d.pos,d.velocity,d.radius,d.age,y)}
      else{mount spray.Splash(d.pos,d.velocity,d.radius,d.age,y)}
    }
  }
  if labels{
    let s=hud_size()
    let title=vec2(40.0,42.0)
    let color=vec4(#e1f3f4,1.0)
    if mode==2{
      text(title,20.0,color,LEFT,"浮力与惯性")
      if effects==0{text(vec2(40.0,104.0),14.0,color,LEFT,"仅水面")}
      if effects==1{text(vec2(40.0,104.0),14.0,color,LEFT,"水面与泡沫")}
      if effects==2{text(vec2(40.0,104.0),14.0,color,LEFT,"水面、泡沫与水膜")}
      if effects==3{text(vec2(40.0,104.0),14.0,color,LEFT,"完整飞溅")}
      if lamps{text(vec2(40.0,132.0),13.0,color,LEFT,"附加灯光已开启")}
      text(vec2(40.0,s.y-68.0),14.0,color,LEFT,"F  分层查看      L  附加灯光")
    }
    else if mode==1{text(title,20.0,color,LEFT,"流水成字")}
    else{text(title,20.0,color,LEFT,"萤光成字")}
    text(vec2(40.0,71.0),11.0,vec4(#9ebacd,1.0),LEFT,"C O N F L U E N C E    /    0{mode}")
    if slow{text(vec2(s.x-36.0,44.0),14.0,color,RIGHT,"0.25 ×")}
    if mode!=2{
      if weight==0.0{text(vec2(36.0,s.y-54.0),13.0,color,LEFT,"自然运动")}
      else if weight<1.0{text(vec2(36.0,s.y-54.0),13.0,color,LEFT,"轮廓引导")}
      else{text(vec2(36.0,s.y-54.0),13.0,color,LEFT,"锁定轮廓")}
    rect(vec2(36.0,s.y-36.0),vec2(142.0,1.85),vec4(#617989,0.68),1.0)
    rect(vec2(36.0,s.y-36.0),vec2(142.0*weight,1.85),vec4(#b1faf5,1.0),1.0)
    }
    text(vec2(s.x-36.0,s.y-35.0),14.0,vec4(#c9e0e5,1.0),RIGHT,"1  水字      2  落水      3  光点       G  雾团       S  慢放      R  重播      空格  暂停      H  隐藏")
  }
}
