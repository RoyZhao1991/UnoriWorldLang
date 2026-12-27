// Frozen first-generation water, only for the A side of this example.
use water from "std/water"
use noise from "std/noise"
// Group of three directional components. Wavenumbers are radians/metre.
// .xy = filtered slope in wind coordinates, .z = signed elevation proxy,
// .w = unresolved slope power for the specular distribution.
fn band(p:vec2,t:f32,dx:vec2,dy:vec2,k:vec3,x:vec3,y:vec3,phase:vec3,sharp:f32)->vec4 {
  let speed=sqrt(k*(vec3(9.81)+k*k*0.000073))
  let a=k*(p.x*x+p.y*y)-speed*t+phase
  let u=(dx.x*x+dx.y*y)*k
  let v=(dy.x*x+dy.y*y)*k
  let filter=saturate(vec3(1.0)-0.068*(u*u+v*v))
  let h=sin(a)
  let c=cos(a)
  let filtered=filter*vec3(1.0,0.78,0.58)
  // Stokes-like bound harmonic. The second harmonic rolls off first.
  let steep=filtered*(c+sharp*filter*filter*(2.0*h*c+0.18*(c*c-h*h)))
  let energy=dot(vec3(1.0)-filter*filter,vec3(1.0,0.6084,0.3364))
  return vec4(dot(x,steep),dot(y,steep),dot(h,filtered)*0.52,energy)
}
fn frame(p:vec2,w:vec2)->vec2{return vec2(dot(p,w),w.x*p.y-w.y*p.x)}

// Side A only. Preserve the first release for direct visual comparison.
pub fn surface(f:Fragment,base:Medium,t:f32,wind:vec2,light:vec3,look:water.Look)->Medium {
  let dir=if dot(wind,wind)<0.0001{vec2(1.0,0.0)}else{normalize(wind)}
  let p=frame(f.world.xz-look.transport,dir)
  let dx=frame(f.worldDx.xz,dir)
  let dy=frame(f.worldDy.xz,dir)
  let bite=saturate(look.chop)
  let spice=saturate(look.ripple)
  let clear=saturate(look.clarity)
  let foam=saturate(look.whitecaps)
  let carrier=frame(-base.focus_normal.xz,dir)
  let moving=p-vec2(0.47,0.03)*t
  let gust=noise.value2(moving*vec2(0.57,1.07)+vec2(82.63,-11.5))
  let eddy=noise.value2(moving*vec2(1.1,0.67)+vec2(5.19,13.67))
  let bent=p+0.23*carrier+vec2(gust-0.5,eddy-0.5)*0.32
  let a=band(bent,t,dx,dy,vec3(5.17,7.47,9.58),vec3(0.977,0.57,0.945),vec3(0.212,-0.822,-0.327),vec3(1.7,0.3,5.7),bite*0.61)
  let q=p+0.07*carrier+0.091*vec2(gust,eddy)+0.019*a.xy
  let b=band(q,t,dx,dy,vec3(13.59,18.1,22.66),vec3(0.825,0.987,0.33),vec3(-0.565,0.161,0.944),vec3(0.04,5.27,1.6),bite*0.51)
  let r=p+0.038*vec2(eddy,gust)+0.012*b.xy+0.008*a.xy
  let c=band(r,t,dx,dy,vec3(35.4,49.7,67.3),vec3(0.997,0.76,-0.18),vec3(-0.077,0.65,0.984),vec3(2.8,4.4,1.17),bite*0.39)
  let d=band(p+0.002*c.xy+0.003*b.xy,t,dx,dy,vec3(105.3,152.2,238.1),vec3(0.921,0.54,0.812),vec3(0.39,-0.842,-0.584),vec3(4.15,2.14,6.1),0.18)
  let scale=0.38+0.74*gust+0.39*eddy
  let broad=vec2(0.144*bite,0.091*bite)
  let capillary=vec2(0.074*spice,0.048*spice)
  let amp=vec4(broad,capillary)*scale
  let low=a.xy*amp.x+b.xy*amp.y
  let short=c.xy*amp.z+d.xy*amp.w
  let detail=low+short
  let across=vec2(-dir.y,dir.x)
  let slope=dir*detail.x+across*detail.y
  let lens=dir*low.x+across*low.y
  var m=base
  m.normal=normalize(mix(base.focus_normal,base.normal,0.28)-vec3(slope.x,0.0,slope.y))
  m.focus_normal=normalize(base.focus_normal-vec3(lens.x,0.0,lens.y)*0.83)
  m.slope_variance=base.slope_variance*0.17+dot(amp*amp,vec4(a.w,b.w,c.w,d.w))*0.079
  m.rough=0.06+0.028*spice
  // Sunlit wave faces scatter blue-green light most strongly at an oblique
  // viewing angle. Keep the true background, transmittance and scene lights.
  let crestSignal=a.z+0.51*b.z+0.17*c.z
  let vis=1.0-saturate(dot(m.normal,f.view))
  let ridge=crestSignal
  let peak=smoothstep(0.08,1.03,ridge)
  let lightward=saturate(dot(m.normal,light)*2.3+0.23)
  let glow=peak*bite*(0.3+0.7*vis)*(0.45+lightward)
  let shallow=vec3(0.062,0.25,0.167)
  let ocean=vec3(0.008,0.067,0.102)
  m.absorption=mix(vec3(0.85,0.35,0.37),vec3(0.44,0.138,0.094),clear)
  m.scattering=mix(shallow,ocean,clear)*(0.52+0.24*lightward)+vec3(0.018,0.23,0.17)*glow
  m.phase=0.34
  m.caustics=0.87
  let crest=smoothstep(0.87,1.32,ridge+0.2*(gust-0.5)) * smoothstep(0.22,0.83,bite)
  if crest>0.001 || base.foam>0.003 {
    let patch=noise.value2((p-vec2(0.86,0.17)*t)*vec2(13.0,22.0)+1.92*b.xy)
    let lace=smoothstep(0.32,0.73,patch+0.11*c.z)
    let film=noise.value2((p-vec2(0.87,0.16)*t)*vec2(67.0,105.0)+2.28*c.xy)
    let flecks=mix(smoothstep(0.48,0.8,film),0.34,smoothstep(0.003,0.019,f.pixelSpan))
    let breakup=mix(lace*(0.46+1.5*flecks),0.41,smoothstep(0.012,0.06,f.pixelSpan))
    m.foam=saturate(base.foam*(0.75+foam*(0.58+1.35*breakup))+crest*foam*breakup*breakup*0.31)
  }
  // Offshore the steeper geometric crests spill into streamers of foam.
  // Advect the breakup pattern with the dominant wave group. Pixel filtering
  // replaces individual bubbles with their mean coverage at a distance.
  if f.world.z>10.0 {
    let reach=smoothstep(10.0,18.0,f.world.z)
    let seaRise=f.world.y
    let steepSide=saturate(0.65-0.58*m.normal.z)
    let glowBand=smoothstep(0.015,0.46,seaRise+0.088*ridge)
    let trough=smoothstep(-0.19,0.18,seaRise)
    m.scattering=m.scattering*(1.0-reach*0.51*(1.0-trough))+vec3(0.014,0.168,0.153)*(reach*glowBand*steepSide)
    let height=seaRise+0.053*ridge+0.095*(gust-0.5)
    let breaking=smoothstep(0.25,0.46,height)*reach
    if breaking>0.001 && foam>0.001{
      let ride=f.world.xz-vec2(1.78,-2.84)*t
      let uv=vec2(dot(ride,vec2(0.53,-0.848)),dot(ride,vec2(0.848,0.53)))
      let outer=noise.value2(uv*vec2(7.4,3.1)+0.43*b.xy)
      let inner=noise.value2(uv*vec2(24.0,13.0)+0.64*c.xy)
      let airy=noise.value2(uv*vec2(106.0,86.0)+0.31*d.xy)
      let pore=mix(airy,0.5,smoothstep(0.005,0.032,f.pixelSpan))
      let bubble=mix(inner,0.5,smoothstep(0.022,0.12,f.pixelSpan))
      let white=smoothstep(0.44,0.78,outer*0.52+bubble*0.31+pore*0.17+0.12*breaking)
      m.foam=saturate(m.foam+foam*breaking*mix(0.08,0.93,white))
    }
  }
  return m
}
