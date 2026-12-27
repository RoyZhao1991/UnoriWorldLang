// Rectangular shallow-water grid with closed, reflecting boundaries.
// All lengths are in metres. The origin is at the centre of the patch.
use flotation from "std/flotation"
use motion from "std/motion"
use waves from "std/waves"
use noise from "std/noise"
@option(1)
pub const SPRAY:i32=256
use mist from "std/particles" with {CAPACITY:SPRAY}
use film from "std/film" with {CAPACITY:SPRAY}
use flow from "std/flow"
@option(2)
pub const NX:i32=65
@option(2)
pub const NZ:i32=49
@option(0.000001)
pub const DX:f32=0.125
@option(0.0)
pub const DEPTH:f32=1.0
@option(0.0)
pub const DAMPING:f32=1.0
pub const SIZE:vec2=vec2(f32(NX-1),f32(NZ-1))*DX
const COUNT:i32=NX*NZ
state cells:[vec4;COUNT]=[vec4(0.0);COUNT]
state q:[vec2;COUNT]=[vec2(0.0);COUNT]
// Static solids are staggered face apertures. Opposite faces share one
// signed flux so a pile cannot create or destroy liquid in adjoining cells.
@option(0)
pub const PILES:i32=0
// Integer division reserves a single placeholder when disabled. Any positive
// option enables one shared mask per cell, independent of the number of piles.
const FACES:i32=1+(COUNT-1)*(1-1/(1+PILES))
state walls:[i32;FACES]=[0;FACES]
pub fn clearPiles(){for i in 0..FACES{walls[i]=0}}
pub fn pile(p:vec2,r:f32){
  if PILES==0 || r<=0.0{return}
  let c=cell(p)
  let span=i32(ceil(r/DX))+2
  let x=i32(c.x)
  let z=i32(c.y)
  for j in max(0,z-span)..min(NZ,z+span+1){
    for i in max(0,x-span)..min(NX,x+span+1){
      let d=(vec2(f32(i),f32(j))-c)*DX
      if dot(d,d)<=r*r{
        let k=j*NX+i
        walls[k]=3
        if i>0{walls[k-1]=walls[k-1]|1}
        if j>0{walls[k-NX]=walls[k-NX]|2}
      }
    }
  }
}
pub fn read(uv:vec2)->vec4{return sample_field(cells,NX,uv)}
fn cell(p:vec2)->vec2 {return (p+0.5*SIZE)/DX}
pub fn height(p:vec2)->f32 {
  let c=clamp(cell(p),vec2(0.0),vec2(f32(NX-1),f32(NZ-1)))
  let ix=min(NX-2,i32(c.x))
  let iz=min(NZ-2,i32(c.y))
  let i=ix+iz*NX
  let u=c.x-f32(ix)
  return mix(mix(cells[i].x,cells[i+1].x,u),mix(cells[i+NX].x,cells[i+NX+1].x,u),c.y-f32(iz))
}
pub fn push(p:vec2,r:f32,kick:f32,drift:vec2,froth:f32){
  let c=cell(p)
  let size=max(1.55,r/DX)
  // The two positive faces are half a cell ahead. Tight support
  // avoids evaluating empty corners for subcell impacts.
  let lo=ceil(c-vec2(size+0.5))
  let hi=floor(c+vec2(size))
  for j in max(0,i32(lo.y))..min(NZ,i32(hi.y)+1){
    for i in max(0,i32(lo.x))..min(NX,i32(hi.x)+1){
      let k=j*NX+i
      let d=vec2(f32(i),f32(j))-c
      let x=flow.impulse((d+vec2(0.5,0.0))/size,kick,drift).x
      let z=flow.impulse((d+vec2(0.0,0.5))/size,kick,drift).y
      q[k]+=vec2(x,z)
      if froth>0.0{cells[k].w=max(cells[k].w,froth*saturate(1.0-dot(d,d)/(size*size)))}
    }
  }
}
// Backtrace the foam on the old flux. The velocity channel is consumed
// before writing the new face, and .w is read-only until the encode pass.
fn advect(k:i32,i:i32,j:i32,drift:vec2,flux:f32)->f32{
  let cellXY=vec2(f32(i),f32(j))
  let b=cellXY-drift-q[k]*flux
  // Do not fetch four neighbours when the backtrace lands exactly on
  // its own texel. No velocity threshold or loss of low-amplitude waves.
  if b.x==cellXY.x && b.y==cellXY.y{return cells[k].w}
  let x=clamp(b.x,0.0,f32(NX-1))
  let y=clamp(b.y,0.0,f32(NZ-1))
  let ix=min(NX-2,i32(x))
  let iz=min(NZ-2,i32(y))
  let a=ix+iz*NX
  let u=x-f32(ix)
  return mix(mix(cells[a].w,cells[a+1].w,u),mix(cells[a+NX].w,cells[a+NX+1].w,u),y-f32(iz))
}
pub fn advance(dt:f32){stepGrid(dt,false,vec2(0.0))}
fn stepGrid(dt:f32,transported:bool,current:vec2){
  let drift=current*(dt/DX)
  let flux=dt/(DX*max(DX,DEPTH))
  let steps=flow.substeps(dt,DX,DEPTH)
  let s=flow.step(dt/f32(steps),DX,DEPTH,DAMPING)
  let output=flow.step(dt,DX,DEPTH,DAMPING)
  for it in 0..steps{
    for j in 0..NZ{
      // A face reads only the current cell and its positive neighbour.
      // Once both faces are known, no later face needs the old height.
      let dz=if j==NZ-1{0}else{NX}
      var left=0.0
      for i in 0..NX{
        let k=j*NX+i
        if transported && it==0{cells[k].y=advect(k,i,j,drift,flux)}
        let dx=if i==NX-1{0}else{1}
        let vel=flow.flux(s,q[k],cells[k].x,vec2(cells[k+dx].x,cells[k+dz].x))
        let mask=if PILES==0{0}else{walls[k]}
        let outflow=vec2(if dx==0 || (mask&1)!=0{0.0}else{vel.x},if dz==0 || (mask&2)!=0{0.0}else{vel.y})
        let above=if j==0{0.0}else{q[k-NX].y}
        q[k]=outflow
        cells[k].x=flow.surface(s,cells[k].x,outflow,vec2(left,above))
        left=outflow.x
      }
    }
  }
  for j in 0..NZ{
    let prev=max(j-1,0)*NX
    let after=min(j+1,NZ-1)*NX
    for i in 0..NX{
      let k=j*NX+i
      let a=vec2(cells[max(k-1,j*NX)].x,cells[prev+i].x)
      let b=vec2(cells[min(k+1,j*NX+NX-1)].x,cells[after+i].x)
      let foam=if transported{cells[k].y}else{cells[k].w}
      cells[k]=flow.encode(output,cells[k].x,a,b,foam)
    }
  }
}

// One description for the CPU waterline and both shader stages.
// frequency is the main deep-water component in Hz. Current is independent of wind.
/// coupling 为新生液滴速度交换率，单位 1/秒。默认 12，0 关闭。splash 控制发射量。
pub struct Liquid {
  level:f32=0.0, current:vec2=vec2(0.0), wind:vec2=vec2(1.0,0.0),
  frequency:f32=0.0, steepness:f32=0.05, roughness:f32=0.072,
  absorption:vec3=vec3(0.78,0.24,0.146), scattering:vec3=vec3(0.036,0.142,0.153),
  turbidity:f32=1.0, density:f32=1000.0, drag:f32=1.0, splash:f32=1.0, coupling:f32=12.0, atomization:f32=1.0,
  transport:vec3=vec3(0.0), resolveImpacts:bool=false
}
pub fn wavelength(w:Liquid)->f32{return 9.81/(TAU*max(0.000001,w.frequency*w.frequency))}
// Integral of the commanded current up to transport.z, continued for swept tests.
fn driftAt(t:f32,w:Liquid)->vec2{return w.transport.xy+w.current*(t-w.transport.z)}
fn swell(p:vec2,t:f32,w:Liquid)->vec3{
  if w.frequency<=0.0 || w.steepness<=0.0{return vec3(0.0)}
  return waves.swell(p-driftAt(t,w),t,w.wind,wavelength(w),w.steepness)
}
fn boundary(uv:vec2)->f32{return waves.envelope(uv,0.09)}
fn still(p:vec2,w:Liquid)->f32{
  return w.level+height(p)*boundary(p/SIZE+vec2(0.5))
}
pub fn waterline(p:vec2,t:f32,w:Liquid)->f32{
  return still(p,w)+swell(p,t,w).y
}
// A miss only needs a negative sign. For a hit, preserve the exact
// waterline arithmetic when interpolating the time of contact.
fn contactDepth(p:vec3,t:f32,w:Liquid,signOnly:bool)->f32{
  let rest=still(p.xz,w)
  if w.frequency<=0.0 || w.steepness<=0.0{return rest-p.y}
  let bound=waves.amplitude(wavelength(w),w.steepness)
  if p.y>rest+bound || (signOnly && p.y<rest-bound){return rest-p.y}
  return rest+swell(p.xz,t,w).y-p.y
}
/// 对大量飞滴做水面碰撞。用三条重力波的解析幅度界限排除远处的点。
pub fn submerged(p:vec3,t:f32,w:Liquid)->bool{
  return contactDepth(p,t,w,true)>=0.0
}
/// 将相机位置、时间和液体参数传给 Camera.immersion。水面需使用 medium two_sided。
pub fn immersion(eye:vec3,t:f32,w:Liquid)->Immersion{
  let depth=waterline(eye.xz,t,w)-eye.y
  if depth<=0.0{return Immersion{}}
  return Immersion{depth:depth,absorption:w.absorption,scattering:w.scattering*max(0.0,w.turbidity)}
}
pub fn offset(v:Vertex,t:f32,w:Liquid)->vec3 {
  return vec3(0.0,w.level+read(v.uv).x*boundary(v.uv),0.0)+swell(v.world.xz,t,w)
}
pub fn optics(f:Fragment,t:f32,w:Liquid)->Medium{
  let sample=read(f.uv)*boundary(f.uv)
  var m=Medium{normal:vec3(0.0,1.0,0.0),focus_normal:vec3(0.0,1.0,0.0),rough:w.roughness}
  if w.frequency>0.0 && w.steepness>0.0{
    var v=f
    v.time=t
    let flow=driftAt(t,w)
    v.world-=vec3(flow.x,0.0,flow.y)
    // Steer the unresolved wave packets with the local surface slope.
    // Bound compression to a fraction of one simulation cell.
    let slope2=dot(sample.yz,sample.yz)
    let shift=sample.yz*(-0.58*DX/sqrt(1.0+slope2))
    let period=wavelength(w)
    let height=sample.x/max(period*w.steepness*0.25,0.00001)
    let agitation=slope2/(0.015+slope2)+sample.w
    m=waves.layeredXZ(v,w.wind,period,w.steepness,w.roughness,shift,vec2(height,agitation))
  }
  m.boundary=true
  m.absorption=w.absorption
  m.scattering=w.scattering*max(0.0,w.turbidity)
  var output=waves.coupled(m,sample)
  if sample.w>0.008 && f.pixelSpan<0.055 {
    // Resolve bubble clusters only on aerated patches. Fade to the same
    // mean coverage when they fall below a pixel.
    let xy=(f.world.xz-driftAt(t,w))*vec2(31.0,37.0)
    let detail=1.0-smoothstep(0.008,0.055,f.pixelSpan)
    let froth=noise.value2(xy+sample.yz*0.79)
    let ridges=noise.value2(xy*0.37+vec2(t*0.24,0.0))
    let amount=sample.w*(1.0+detail*(1.54*froth+1.01*ridges-1.275))
    output.foam=saturate(amount)
  }
  return output
}

// Local velocity at a cell centre from the two staggered faces on each axis.
fn localFlow(i:i32,j:i32)->vec2{
  let k=j*NX+i
  let x=if i>0{q[k-1].x}else{0.0}
  let z=if j>0{q[k-NX].y}else{0.0}
  return (q[k]+vec2(x,z))*(0.5/max(DEPTH,DX))
}
pub fn smoothVelocity(p:vec2,w:Liquid)->vec2{
  let c=clamp(cell(p),vec2(0.0),vec2(f32(NX-1),f32(NZ-1)))
  let i=min(NX-2,i32(c.x))
  let j=min(NZ-2,i32(c.y))
  let u=c.x-f32(i)
  return w.current+mix(mix(localFlow(i,j),localFlow(i+1,j),u),mix(localFlow(i,j+1),localFlow(i+1,j+1),u),c.y-f32(j))
}
pub fn velocity(p:vec2,w:Liquid)->vec2 {
  let c=cell(p)
  let i=i32(round(c.x))
  let j=i32(round(c.y))
  if i<0 || j<0 || i>=NX || j>=NZ{return w.current}
  return w.current+localFlow(i,j)
}
pub fn capVolume(radius:f32,depth:f32)->f32 {
  let h=clamp(depth,0.0,2.0*radius)
  return PI*h*h*(radius-h/3.0)
}
pub struct Contact {
  volume:f32=0.0, displaced:f32=0.0, impulse:vec3=vec3(0.0), emitted:i32=0
}
state seed:i32=0
state remainder:f32=0.0
pub fn count()->i32{return mist.count()}
pub fn drop(i:i32)->mist.Particle{return mist.get(i)}
/// 用 spray.breakTime(d.radius) 传入附着时长，脱离后不再采样波面。View only.
pub fn sprayY(d:mist.Particle,t:f32,w:Liquid,lifetime:f32)->f32{
  if d.age>=lifetime{return 0.0}
  return waterline(d.pos.xz-d.velocity.xz*d.age,t,w)
}
// Separate optical remnants from the momentum carriers. A remnant
// never displaces water, blocks a new ejection or spawns more particles.
struct Return {at:vec2, drift:vec2, born:f32, life:f32, radius:f32, strength:f32, lift:f32=0.0, spin:f32=0.0}
const EMPTY:Return=Return{at:vec2(0.0),drift:vec2(0.0),born:0.0,life:0.0,radius:0.0,strength:0.0}
state returns:[Return;SPRAY]=[EMPTY;SPRAY]
state active:i32=0
pub fn mistCount()->i32{return active}
pub fn clearSpray(){film.clear();mist.clear();seed=0;remainder=0.0;active=0}
/// 传入步末位置和速度。落水时只注入一次波动，返回 true 后由调用者回收飞滴。
pub fn land(pos:vec3,v:vec3,r:f32,t:f32,dt:f32,w:Liquid)->bool{
  if r<=0.0 || dt<=0.0 || v.y>=0.0{return false}
  // Recover the crossing within this step instead of placing it at a
  // submerged endpoint. Only droplets that actually hit pay for this.
  let depth=contactDepth(pos,t,w,false)
  if depth<0.0{return false}
  let before=pos.y-v.y*dt-waterline(pos.xz-v.xz*dt,t-dt,w)
  if before<=0.0{return true}
  let speed=(before+depth)/dt
  let back=clamp(depth/speed,0.0,dt)
  let xz=pos.xz-v.xz*back
  let impulse=r*min(5.0,speed)
  let flux=impulse*0.65
  let foam=0.24*saturate(impulse*70.0)
  push(xz,DX*1.65,flux,vec2(0.0),foam)
  if active>=SPRAY || w.atomization<=0.0{return true}
  // A Weber-like ratio controls breakup. The threshold is a smooth
  // authoring response, not a universal critical Weber number.
  let we=max(0.0,w.density)*2.0*r*speed*speed/0.073
  let amount=smoothstep(18.0,360.0,we)*saturate(impulse*110.0)
  if amount<0.01{return true}
  let lift=min(1.4,speed*0.31)
  let size=min(0.18,4.0*r+0.038*lift)
  let drift=w.current+(v.xz-w.current)*0.15+w.wind*(0.064/max(0.00001,length(w.wind)))
  let spin=noise.hash2(i32(xz.x*8192.0),i32((xz.y+t-back)*8192.0))
  returns[active]=Return{at:xz,drift:drift,born:t-back,life:0.18+lift*0.22,
    radius:size,strength:amount*w.atomization,lift:lift,spin:spin}
  active+=1
  return true
}
/// 读取一次回落的飞滴和雾，用当前水面锚定高度，传给 spray.Reentry。
pub fn mistAt(i:i32,t:f32,w:Liquid)->flow.Mist{
  let a=returns[i]
  let elapsed=t-a.born
  let xz=a.at+a.drift*elapsed
  return flow.Mist{anchor:vec3(xz.x,waterline(xz,t,w),xz.y),
    radius:a.radius,age:elapsed/a.life,strength:a.strength,elapsed:elapsed,lift:a.lift,seed:a.spin}
}
pub fn reset(){
  clearSpray()
  for i in 0..COUNT{cells[i]=vec4(0.0);q[i]=vec2(0.0)}
}
// The integration probes occupy the interior. Move emission to the true
// exterior of a box, or to the open sides of an elliptical hull section.
struct Boundary {
  rot:quat=NO_ROTATION, half:vec3=vec3(0.0), center:vec3=vec3(0.0),
  axis:vec2=vec2(0.0), width:f32=0.0
}
fn slab(p:f32,d:f32,h:f32)->f32 {
  if abs(d)<0.000001{return 1.0e9}
  return (sign(d)*h-p)/d
}
fn eject(p:vec3,rim:f32,path:vec3,speed:f32,amount:f32,tag:i32,shell:Boundary,burst:f32)->i32 {
  if amount<=0.0{return 0}
  let budget=remainder+min(amount,64.0)
  let n=min(i32(budget),mist.CAPACITY-mist.count())
  remainder=fract(budget)
  for i in 0..n{
    seed+=1
    let a=TAU*fract(0.618034*f32(seed%65536)+0.061*noise.hash(seed))
    var dir=vec3(cos(a),0.0,sin(a))
    var span=rim
    if shell.half.x>0.0{
      let local=conjugate(shell.rot)*(p-shell.center)
      let v=conjugate(shell.rot)*dir
      let extent=shell.half
      span=max(rim,min(slab(local.x,v.x,extent.x),min(slab(local.y,v.y,extent.y),slab(local.z,v.z,extent.z))))
    }else if shell.width>0.0{
      let side=vec2(-shell.axis.y,shell.axis.x)
      let outward=side*sign(dot(dir.xz,side))
      let fan=normalize(outward+0.45*dir.xz)
      dir=vec3(fan.x,0.0,fan.y)
      span=rim*shell.width/max(0.65,dot(outward,fan))
    }
    let rand=noise.hash(seed+823)
    // Strong impacts entrain larger parcels in the leading edge of a sheet.
    let size=0.00145+0.0054*rand*rand*rand+burst*(0.002+0.008*rand)
    let rise=(0.32+noise.hash(seed+47)*1.03)*min(3.3,speed)
    let radial=(0.21+0.71*noise.hash(seed+203))*min(speed,4.2)
    let v=vec3(path.x,0.0,path.z)*0.47+dir*radial+vec3(0.0,rise,0.0)
    let edge=p+dir*(span+size*(0.4+noise.hash(seed+124)))
    mist.spawn(edge+vec3(0.0,size,0.0),v,size,tag)
    // Air enters at the impact perimeter, not at the hidden sphere centre.
    let c=cell(edge.xz)
    let ix=i32(round(c.x))
    let iz=i32(round(c.y))
    if ix>=0 && ix<NX && iz>=0 && iz<NZ{
      let j=ix+iz*NX
      cells[j].w=max(cells[j].w,saturate(0.10*rise+size*8.0))
    }
  }
  return n
}
// Swept spheres: use the change in submerged volume even if both endpoints
// miss the interface. Weight scales volume for overlapping hull samples.
// shareMass=0 denotes prescribed motion. No reaction is applied to the animator.
@discard
fn probe(prev:vec3,pos:vec3,r:f32,weight:f32,shareMass:f32,t:f32,dt:f32,w:Liquid,shell:Boundary)->Contact{
  if r<=0.0 || dt<=0.0 || weight<=0.0 || w.density<=0.0{return Contact{}}
  let y0=waterline(prev.xz,t-dt,w)
  let y1=waterline(pos.xz,t,w)
  let d0=y0-prev.y
  let d1=y1-pos.y
  if max(d0,d1)<= -r{return Contact{}}
  let change=d1-d0
  let immersed=min(d0,d1)>=r
  let u=if !immersed && abs(change)>0.000001{saturate(-d0/change)}else{0.5}
  let atPoint=mix(prev,pos,u)
  let edge=abs(atPoint.xz)-SIZE*0.5
  if max(edge.x,edge.y)>0.0{return Contact{}}
  let volume=weight*capVolume(r,d1+r)
  let dv=volume-weight*capVolume(r,d0+r)
  let current=if w.resolveImpacts && shareMass>0.0{smoothVelocity(atPoint.xz,w)}else{velocity(atPoint.xz,w)}
  let path=(pos-prev)/dt
  let slip=vec3(path.x-current.x,if immersed{path.y}else{-change/dt},path.z-current.y)
  let density=w.density
  let full=(4.0*PI/3.0)*r*r*r*weight
  // Average the two immersed areas: leaving the surface can still
  // entrain liquid even when the end sample is completely dry.
  let projected=PI*r*r*weight*sqrt(max(0.0,volume-0.5*dv)/full)
  let lineArea=PI*max(0.0,r*r-d1*d1)*weight
  let radiation=0.19*lineArea*sqrt(9.81*r)
  let drag=density*max(0.0,w.drag)*(0.5*projected*length(slip)+radiation)*dt
  let entrained=drag+density*max(0.0,dv)*0.55
  let effective=if shareMass>0.0{shareMass*entrained/(shareMass+entrained)}else{entrained}
  let j=vec3(0.0,9.81*density*volume*dt,0.0)-slip*effective
  // A quadrature sample can stand for a wider slice of the hull.
  // Spread its pressure over the represented cross section. Retain
  // the geometric radius for small weights and a multi-cell footprint.
  let span=max(2.55*DX,2.12*r*sqrt(max(1.0,weight)))
  var emitted=0
  // A submerged moving volume still transfers momentum. Project its
  // pressure footprint onto the surface, filtering high spatial frequencies
  // with clearance. The staggered flux is conservative even at a wall.
  if immersed && effective>0.0 {
    let gap=min(d0,d1)-r
    let extent=span
    let coupling=exp(-gap/extent)
    if coupling>0.001{
      let width=extent+0.5*gap
      let mass=effective*coupling/(density*width*width)
      // Move momentum along the track. The normalised pressure kernel
      // integrates to pi/3 over the unit disc. Advancing its centre
      // toward the leading edge leaves a dipole along the wake.
      let shear=slip.xz*min(0.14,3.0*mass/PI)
      // Gradient of the moving dynamic pressure head, scaled to the
      // sub-grid projected area and the time spent over this footprint.
      let head=0.5*dot(slip.xz,slip.xz)*max(0.0,w.drag)
      let pressure=4.0*head*min(1.0,projected/(0.5*width*width))*DEPTH*dt/width
      let radial=clamp(pressure*coupling,-0.31,0.31)
      let lift=clamp(-mass*slip.y,-0.31,0.31)
      let offset=slip.xz*(0.42*width/max(0.001,length(slip.xz)))
      push(atPoint.xz,width,radial+lift,shear,0.0)
      if radial>0.0{push(atPoint.xz+offset,width,-radial,vec2(0.0),0.0)}
    }
  }else if !immersed {
    // Integral of |u|(1-|u|²)² on the unit disc is 16π/105.
    // Volume times wave speed is the radial flux impulse integrated
    // over area. Limit it by the momentum exchanged with the body.
    let area=span*span
    let c=sqrt(9.81*DEPTH)
    let momentum=effective*abs(slip.y)/density
    let pulse=sign(dv)*min(abs(dv)*c,momentum)
    let kick=clamp((105.0/(16.0*PI))*pulse/area,-0.5*DEPTH*c,0.5*DEPTH*c)
    let shear=slip.xz*min(0.066,effective/(density*area))
    let speed=abs(slip.y)
    let depth=mix(d0,d1,u)
    let rim=sqrt(max(0.0,r*r-depth*depth))
    // Displace first. Air enters at the perimeter or breaking crest.
    push(atPoint.xz,span,kick,shear,0.0)
    // Wave-following floaters should bob without spraying continuously.
    let energy=smoothstep(0.24,0.61,speed)
    if energy>0.0 && w.splash>0.0 && abs(dv)>0.0{
      let surface=vec3(atPoint.x,mix(y0,y1,u)+0.008,atPoint.z)
      let lift=min(3.6,speed+0.52*sqrt(9.81*rim))
      let burst=if w.resolveImpacts && shareMass>0.0 && dv>0.0{smoothstep(0.82,3.72,speed)}else{0.0}
      emitted=eject(surface,rim,path,lift,energy*abs(dv)*w.splash*365.0,if dv>0.0{1}else{-1},shell,burst)
    }
  }
  return Contact{volume:volume,displaced:dv,impulse:j,emitted:emitted}
}
@discard
pub fn contact(prev:vec3,pos:vec3,r:f32,weight:f32,shareMass:f32,t:f32,dt:f32,w:Liquid)->Contact{
  return probe(prev,pos,r,weight,shareMass,t,dt,w,Boundary{})
}
// halfAxes = (vertical, transverse) semi-axes. Each slice integrates
// exactly its own volume, even when adjacent spherical probes overlap.
@discard
pub fn section(prev:vec3,pos:vec3,axis:vec2,halfAxes:vec2,span:f32,t:f32,dt:f32,w:Liquid)->Contact{
  let r=halfAxes.x
  if r<=0.0 || halfAxes.y<=0.0 || length(axis)<0.000001{return Contact{}}
  let weight=0.75*halfAxes.y*span/(r*r)
  return probe(prev,pos,r,weight,0.0,t,dt,w,Boundary{axis:normalize(axis),width:halfAxes.y/r})
}
/// 用上帧与本帧中心、半径和体积权重驱动水面。相对水流决定阻力，完全浸没时只留尾流。
@discard
pub fn sweep(prev:vec3,pos:vec3,r:f32,weight:f32,t:f32,dt:f32,w:Liquid)->Contact{
  return contact(prev,pos,r,weight,0.0,t,dt,w)
}
// body is at t-dt. Probe its predicted end pose, apply all impulses once.
pub fn floatSphere(body:motion.Body,r:f32,t:f32,dt:f32,w:Liquid)->motion.Body{
  if body.mass<=0.0 || dt<=0.0{return body}
  let hit=contact(body.pos,body.pos+body.velocity*dt,r,1.0,body.mass,t,dt,w)
  return motion.integrate(body,motion.Impulse{linear:hit.impulse},vec3(0.0,-9.81,0.0),dt)
}
pub fn floatBox(body:motion.Body,size:vec3,t:f32,dt:f32,w:Liquid)->motion.Body{
  if body.mass<=0.0 || dt<=0.0{return body}
  let shell=Boundary{rot:body.rot,center:body.pos+body.velocity*(0.5*dt),half:size*0.5}
  var load=motion.Impulse{}
  // Sample the whole body in its local frame. Subdivide long axes
  // instead of pushing eight narrow jets into the same contact plane.
  let thin=min(size.x,min(size.y,size.z))
  if thin<=0.0{return body}
  let side=max(thin,DX)
  // A single row of probes cannot react to roll. Keep two samples
  // across each broad face even when the box is smaller than a cell.
  let base=max(vec3(1.0),round(size/side))
  let across=base.x+base.y+base.z-max(base.x,max(base.y,base.z))
  let counts=if across<3.0{max(base,vec3(2.0))}else{base}
  let nx=i32(counts.x)
  let ny=i32(counts.y)
  let nz=i32(counts.z)
  let count=counts.x*counts.y*counts.z
  let cellSize=size/counts
  let r=0.5*min(cellSize.x,min(cellSize.y,cellSize.z))
  let weight=cellSize.x*cellSize.y*cellSize.z/max(0.000000001,capVolume(r,2.0*r))
  for i in 0..nx*ny*nz{
    let index=vec3(f32(i%nx),f32((i/nx)%ny),f32(i/(nx*ny)))
    let arm=body.rot*((index+vec3(0.5)-counts*0.5)*cellSize)
    let p=body.pos+arm
    let hit=probe(p,p+motion.velocityAt(body,arm)*dt,r,weight,body.mass/count,t,dt,w,shell)
    load=motion.apply(load,arm,hit.impulse)
  }
  return motion.integrate(body,load,vec3(0.0,-9.81,0.0),dt)
}
// Taper both deposited mass and the returned impulse by the same
// fraction. This retires a parcel continuously without adding momentum.
fn attached(age:f32)->f32{return 1.0-smoothstep(0.095,0.16,age)}
// One settling pass. Returning droplets add momentum but never emit children.
pub fn simulate(t:f32,dt:f32,w:Liquid){
  if dt<=0.0{return}
  // Couple only young parcels. A detached drop travels ballistically.
  // The cell width is measured in metres, independent of viewport or view.
  var retire=active
  while retire>0{
    retire-=1
    if t-returns[retire].born>=returns[retire].life{
      active-=1
      if retire!=active{returns[retire]=returns[active]}
    }
  }
  var i=mist.count()
  film.clear()
  let cellWidth=max(DX,0.045)
  let exchange=i>1 && w.coupling>0.0
  if exchange{
    for j in 0..i{
      let a=mist.get(j)
      if a.age>=0.16{continue}
      let r=a.radius/cellWidth
      film.scatter(a.pos/cellWidth,a.velocity,r*r*r*attached(a.age))
    }
    film.project(dt,w.coupling)
  }
  while i>0{
    i-=1
    let a=mist.get(i)
    var accel=vec3(0.0,-9.81,0.0)
    if exchange && a.age<0.16{accel+=film.delta(a.pos/cellWidth,a.velocity)*(attached(a.age)/dt)}
    let d=mist.step(i,dt,accel,vec3(w.current.x,0.0,w.current.y),0.24)
    if land(d.pos,d.velocity,d.radius,t,dt,w){mist.remove(i)}
  }
  stepGrid(dt,true,w.current)
}

/// Advance a moored, flared hull on this basin. Cargo in kg, push in N·s.
/// Call before simulate() to apply the reaction to the same flux grid.
pub fn floatHull(h:flotation.Hull,ship:motion.Body,at:vec2,loadKg:f32,push:vec3,t:f32,dt:f32,w:Liquid)->flotation.Step{
  if dt<=0.0 || w.density<=0.0 || h.mass<=0.0{return flotation.Step{next:ship,reading:flotation.Reading{}}}
  var b=ship
  let kg=h.mass+max(0.0,loadKg)
  b.mass=kg
  b.inertia=vec3(1.14,1.24,0.19)*h.mass+vec3(0.49,0.54,0.084)*max(0.0,loadKg)
  let up=b.rot*vec3(0.0,1.0,0.0)
  let right=b.rot*vec3(1.0,0.0,0.0)
  let forward=b.rot*vec3(0.0,0.0,1.0)
  var force=motion.apply(motion.Impulse{},forward*0.71+up*0.19,push)
  var displaced=0.0
  var wake=0.0
  let ds=h.length/12.0
  // Four transverse strips at each station preserve righting torque under
  // asymmetric loads. Use a flared waterplane, truncated at the sheer.
  for i in 0..12{
    let u=(f32(i)+0.5)/6.0-1.0
    let half=flotation.beam(h,u)
    let floorY= -h.keel+h.rise*u*u
    let depth=0.369+0.185*u*u+0.105*u*u*u-floorY
    let keel=forward*(u*h.length*0.5)+up*(floorY-h.center)
    let breadth=half*(0.62+0.38*saturate(-floorY/depth))
    for j in 0..4{
      let side=(f32(j)-1.5)*0.5
      let arm=keel+right*(side*breadth)
      let p=b.pos+arm
      let speed=motion.velocityAt(b,arm)
      let level=waterline(p.xz,t,w)
      let wet=clamp((level-p.y)/max(up.y,0.68),0.0,depth)
      if wet<0.00001{continue}
      let width=half*(0.62+0.19*wet/depth)
      let area=width*0.5*ds
      let volume=area*wet
      displaced+=volume
      let flow=smoothVelocity(p.xz,w)
      let rise=(level-waterline(p.xz,t-dt,w))/dt
      let relative=speed-vec3(flow.x,rise,flow.y)
      let normal=relative.y
      let across=dot(relative,right)
      let along=dot(relative,forward)
      let buoy=9.81*w.density*volume
      let soaking=smoothstep(0.0,0.066,wet)
      let lift=buoy-clamp(normal*(0.83+0.36*abs(normal))*w.density*area*soaking*w.drag,-2.0*buoy,1.4*buoy)
      let drag= -w.density*area*soaking*w.drag*(right*across*(0.132+0.24*abs(across))+forward*along*(0.048+0.067*abs(along)))
      let jolt=(vec3(0.0,lift,0.0)+drag)*dt
      force=motion.apply(force,arm+up*(0.5*wet),jolt)
      // Momentum transfer at the hull perimeter. Flux deposits generate
      // travelling pressure waves while keeping the closed basin's mean.
      if j==0 || j==3{
        let rim=sign(side)
        let edge=p.xz+right.xz*(rim*width*0.34)
        let slip=across*rim+along*u*0.43
        let radial=clamp((-normal*1.9+slip*2.7)*dt*soaking,-0.045,0.045)
        let shear= -drag.xz*(dt/(w.density*0.078))
        let speed2=abs(slip)+0.55*abs(normal)
        let churn=smoothstep(0.22,1.02,speed2)*soaking
        push(edge,0.329,radial,shear,0.86*churn)
        wake+=abs(radial)
      }
    }
  }
  force=flotation.moor(b,at,force,dt)
  let out=motion.integrate(b,force,vec3(0.0,-9.81,0.0),dt)
  let base=out.pos-out.rot*vec3(0.0,h.center+h.keel,0.0)
  let draft=max(0.0,waterline(base.xz,t,w)-base.y)
  let r=flotation.Reading{liters:displaced*1000.0,buoyancy:9.81*w.density*displaced,draft:draft,speed:length(out.velocity.xz),torque:force.angular/dt,wake:wake}
  return flotation.Step{next:out,reading:r}
}
