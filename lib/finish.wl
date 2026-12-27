// Scale-aware material helpers, shared between CPU and shader expressions.
use noise from "std/noise"
pub fn falloff(distance_:f32,range_:f32)->f32 {
  return 1.0-smoothstep(range_*0.37,range_,distance_)
}
pub fn grain(p:vec2,dist:f32)->f32 {
  if dist>=15.0 { return 0.0 }
  return (noise.value2(p*55.0)-0.5)*falloff(dist,15.0)
}
pub fn wet(p:vec2,dist:f32,t:f32)->vec3 {
  if dist>=33.0 { return vec3(0.0,1.0,0.0) }
  let streak=noise.value2(p*vec2(17.0,3.7)+vec2(0.0,t*0.36))-0.5
  let ripple=noise.value2(p*vec2(6.0,51.0)-vec2(t*0.38,0.0))-0.5
  let k=falloff(dist,33.0)
  return normalize(vec3(streak*0.051*k,1.0,(ripple*0.29+streak*0.09)*k))
}
// A shallow surface mounted in local XY. Keep a small border in UV space.
pub fn panelTint(uv:vec2,center:vec3,border:vec3,width:f32)->vec3 {
  let edge=max(abs(uv.x),abs(uv.y))
  return mix(center,border,smoothstep(1.0-width-0.012,1.0-width,edge))
}

// Seam mask on a repeating rectangular panel. A world-space feather and
// distance fade keep small joints from flashing in the distance.
pub fn seam(uv:vec2,halfWidth:f32,feather:f32)->f32 {
  let d=abs(fract(uv)-vec2(0.5))
  return 1.0-smoothstep(halfWidth,halfWidth+max(0.00001,feather),0.5-max(d.x,d.y))
}
// Grain runs along local X. Broad oxidation survives after tool marks fade.
fn brushedField(uv:vec2,dist:f32)->vec2 {
  let stain=noise.value2(uv*vec2(2.4,3.0))
  let fade=falloff(dist,9.0)
  var line=0.0
  if fade>0.0 { line=(noise.value2(uv*vec2(4.0,123.0))-0.5)*fade }
  return vec2(stain,line)
}
fn alloy(data:vec2,n:vec3,base:vec3)->Surface {
  let stain=data.x
  let line=data.y
  let oxide=smoothstep(0.55,0.93,stain)
  return Surface{albedo:base*(0.85+0.19*stain+0.22*line),metal:0.84-0.37*oxide,rough:0.193+0.22*oxide+0.163*line,normal:n,anisotropy:-0.77*(1.0-oxide)}
}
pub fn brushed(uv:vec2,dist:f32,base:vec3,n:vec3)->Surface {
  let data=brushedField(uv,dist)
  var s=alloy(data,n,base)
  s.grain=uv.x
  s.height=data.y*0.00036
  return s
}
// Meter-scale planar projection with an explicit fibre basis.
pub fn projected(p:vec3,n:vec3,dist:f32,base:vec3,u:vec3,v:vec3)->Surface {
  let data=brushedField(vec2(dot(p,u),dot(p,v)),dist)
  let across=v-n*dot(v,n)
  var s=alloy(data,n,base)
  s.normal=normalize(n+across*(data.y*0.081))
  s.tangent=cross(n,v)
  return s
}
// Parallel plane behind a pane. Supply a signed tangent-space view vector,
// in-plane units per meter and physical depth. Bound grazing parallax.
pub fn recess(uv:vec2,eye:vec3,density:vec2,depth:f32)->vec2 {
  return uv-eye.xy*density*(depth/max(0.22,abs(eye.z)))
}

// Soft analytic footprint on the receiving plane. p and radii must be
// in the same local units. One radius reaches the foot's contact edge.
pub fn footprint(p:vec2,radii:vec2)->f32 {
  let x=length(p/max(abs(radii),vec2(0.00001)))
  let rim=1.0-smoothstep(0.89,1.32,x)
  let skirt=1.0-smoothstep(0.97,2.7,x)
  return 1.0-0.58*rim-0.29*skirt
}
// Normal of a thin water film on XZ. A ring fades out before it crosses
// the edge of its cell. Distant highlights use the low frequency flow.
pub fn waterFilm(p:vec2,dist:f32,t:f32,wetness:f32)->vec3 {
  let wet_=saturate(wetness)
  let flow=wet(p,dist,t)
  var slope=flow.xz*(0.52-0.39*wet_)
  if dist<13.0 && wet_>0.05 {
    let q=p*1.34
    let ix=i32(floor(q.x))
    let iz=i32(floor(q.y))
    let k=noise.hash2(ix,iz)
    let a=fract(t*(0.91+0.44*k)+k*8.0)
    let d=fract(q)-(vec2(k,noise.hash2(iz+42,ix))*0.29+vec2(0.35))
    let r=length(d)
    let w=(r-0.305*a)*22.0
    let mask=1.0-smoothstep(0.258,0.344,r)
    slope+=d*(0.028*mask*wet_*falloff(dist,13.0)*a*(1.0-a)*sin(w*3.1)/((0.024+r)*(0.28+w*w)))
  }
  return normalize(vec3(slope.x,1.0,slope.y))
}

// The following finishes work in metres and linear RGB. Attenuate high
// frequencies by projected footprint, returning unresolved variance to
// the roughness rather than allowing single bright grains to flicker.
// Pass Fragment.pixelSpan for coordinates measured in world metres.
// Absorption in inverse metres, physical thickness in metres. Neither
// the surface frame nor the base microrelief changes under the coating.
pub fn layer(base:Surface,coverage:f32,width:f32,absorption:vec3,thickness:f32)->Surface{
 var s=base
 s.clearcoat=saturate(coverage)
 s.coat_rough=saturate(width)
 s.coat_depth=max(absorption,vec3(0.0))*max(0.0,thickness)
 return s
}
// Measured linear RGB transmittance through one reference thickness
// at normal incidence, excluding interface reflection. The two path
// lengths (incoming and outgoing) are applied by the lighting stage.
pub fn glaze(base:Surface,coverage:f32,width:f32,transmission:vec3,thicknessRatio:f32)->Surface{
 let t=clamp(transmission,vec3(0.000001),vec3(1.0))
 return layer(base,coverage,width,-log(t),thicknessRatio)
}
// Water-like outer interface over bare material or a varnish. A second
// call updates this film, without replacing the underlying finish.
pub fn film(base:Surface,coverage:f32,width:f32,transmission:vec3,thicknessRatio:f32)->Surface{
 var s=base
 s.film_weight=saturate(coverage)
 s.film_rough=saturate(width)
 s.film_depth=-log(clamp(transmission,vec3(0.000001),vec3(1.0)))*max(thicknessRatio,0.0)
 return s
}
pub fn lacquer(p:vec3,n:vec3,width:f32,pigment:vec3,flake:f32,clear:f32,occlusion:f32)->Surface{
 let amount=saturate(flake)
 let peel=1.0-smoothstep(0.0012,0.009,width)
 var fleck=0.0
 var texture_=0.0
 if peel>0.0 {
  texture_=(noise.value3(p*74.0)-0.5)*peel
  if width<0.0035{fleck=(noise.value3(p*298.0)-0.5)*(1.0-smoothstep(0.0006,0.0035,width))}
 }
 // Resolve the pigment and flake layers under a separate dielectric film.
 // Fine facets alter the base, orange peel only bends the outer reflection.
 let coverage=amount*(0.53+0.32*fleck)
 let base=pigment*(1.0+amount*(0.19*texture_+0.55*fleck))
 return Surface{normal:n,albedo:base,metal:coverage,rough:0.39-0.11*coverage+fleck*0.18,
   height:fleck*amount*0.00029,scene_reflection:saturate(clear),clearcoat:saturate(clear),coat_height:texture_*0.00023,
   coat_rough:0.103+0.044*texture_+0.023*(1.0-peel),ao:saturate(occlusion),ior:1.51}
}
// Two-over-two twill. The two bundles alternate in local coordinates.
// The average colour and lobe are retained when individual tows disappear.
pub fn twill(uv:vec2,n:vec3,px:f32,pitch:f32,base:vec3,resin:f32)->Surface {
 let d=max(pitch,0.0001)
 let cover=1.0-smoothstep(0.19,0.50,px/d)
 var weft=0.0
 var axis=0.0
 if cover>0.0{
  let t=vec2(uv.x+uv.y,uv.x-uv.y)*(0.707107/d)
  let over=step(0.5,fract((floor(t.x)+floor(t.y))*0.25))
  axis=cover*(2.0*over-1.0)
  let offset=mix(t.x,t.y,over)
  let crown=sin(PI*fract(offset))
  weft=cover*((over-0.5)*0.4+(crown-0.6)*0.88)
 }
 return Surface{normal:n,height:weft*d*0.053,grain:uv.x+uv.y,anisotropy:axis*0.82,
  albedo:base*(1.0+weft*0.79),rough:0.49-weft*0.18-0.03*cover+0.024*(1.0-cover*cover),metal:0.17,
  clearcoat:saturate(resin),coat_rough:0.18,ior:1.46}
}
// Metre-scale UVs orient the wear pattern. Pigment is linear RGB.
pub fn rubber(uv:vec2,n:vec3,px:f32,base:vec3,wear:f32)->Surface{
 var rub=0.0
 var marks=0.0
 if px<0.057 {
  rub=(noise.value2(uv*vec2(29.0,4.8))-0.5)*(1.0-smoothstep(0.014,0.057,px))
  if px<0.011{marks=(noise.value2(uv*vec2(154.0,29.0))-0.5)*(1.0-smoothstep(0.002,0.011,px))}
 }
 let w=saturate(wear)
 // Polished streaks and rough abraded areas have different lobe widths.
 let polish=w*smoothstep(-0.29,0.38,rub+marks*0.48)
 let colour=base*(1.0+w*0.78+rub*0.62+marks*0.79)
 return Surface{normal:n,height:0.0012*rub+0.00052*marks,grain:uv.y,anisotropy:-0.42*w,
  albedo:colour,rough:clamp(0.77-0.19*polish+0.12*rub+0.21*marks,0.34,0.98),ior:1.485}
}
// Aggregate and binder on an arbitrary plane. U follows the tangent.
pub fn pavement(p:vec2,n:vec3,tangent:vec3,px:f32,base:vec3,wear:f32,coat_:f32,ao_:f32)->Surface {
 let w=saturate(wear)
 let gloss=saturate(coat_)
 let clumps=noise.value2(p*2.6)-0.5
 var chips=0.0
 var relief=0.0
 if px<0.068 {
  let low=1.0-smoothstep(0.014,0.068,px)
  let clast=(noise.value2(p*16.0)-0.5)*low
  chips=clast*0.55
  relief=clast*0.004
  if px<0.019 {
   let grain=(noise.value2(p*87.0)-0.5)*(1.0-smoothstep(0.002,0.019,px))
   chips+=grain
   relief+=grain*0.0026
  }
 }
 let a=base*(1.0+0.17*clumps+chips*(0.68-0.35*gloss))*(1.0-w*0.24)
 let r=clamp(0.748+clumps*0.102-chips*0.18-0.161*w-0.29*gloss,0.22,0.95)
 return Surface{normal:n,height:relief*(1.0-0.42*w),coat_height:relief*(1.0-gloss),albedo:a,rough:r,clearcoat:gloss*0.69,coat_rough:0.26,ao:saturate(ao_)}
}

// Pigment, tooling texture and seam masks are independent. Supply a profile
// from the part being manufactured when a raised mould line is intended.
pub fn molded(p:vec3,n:vec3,px:f32,pigment:vec3,roughness:f32,grainSize:f32,relief:f32)->Surface{
 let scale=max(grainSize,0.00001)
 let amt=saturate(relief)
 let visible=1.0-smoothstep(0.32,1.45,px/scale)
 var normal=n
 var value=0.0
 if amt*visible>0.0{
  let q=p/scale
  let r=vec3(noise.value3(q),noise.value3(q+vec3(11.2,43.3,21.0)),noise.value3(q+vec3(0.92,8.8,9.8)))-vec3(0.5)
  let delta=amt*visible
  normal=normalize(n+(r-n*dot(n,r))*delta)
  value=delta*r.z
 }
 return Surface{normal:normal,albedo:pigment*(1.0+value*0.1),ior:1.49,rough:saturate(roughness+0.15*value+amt*0.12*(1.0-visible))}
}
pub fn textile(uv:vec2,n:vec3,px:f32,pigment:vec3,pitch:f32,nap:f32)->Surface{
 let weave=twill(uv,n,px,pitch,pigment,0.0)
 var fabric=weave
 fabric.metal=0.0
 fabric.rough=saturate(weave.rough+0.28)
 fabric.sheen=saturate(nap)
 fabric.ior=1.32
 return fabric
}
// Lightweight diffusion approximation for matte, translucent dielectrics.
pub fn diffuseLayer(p:vec3,n:vec3,px:f32,pigment:vec3,roughness:f32,wrap:vec3,grainSize:f32)->Surface{
 let detail=molded(p,n,px,pigment,roughness,grainSize,0.21)
 return Surface{normal:detail.normal,albedo:detail.albedo,rough:detail.rough,ior:1.4,scatter:wrap}
}

// Rotate the material frame without rotating geometry. The first axis
// points in the requested texture direction. Use continuous coordinates.
pub fn axes(uv:vec2,angle:f32)->vec2 {
  let c=cos(angle)
  let s=sin(angle)
  return vec2(c*uv.x+s*uv.y,c*uv.y-s*uv.x)
}
// Seamless phase on a doubly periodic chart. Provide the physical size
// of one turn on each axis for a near-constant pitch. The input angle
// denotes the direction of the lines, not their gradient.
pub fn winding(uv:vec2,period:vec2,pitch:f32,angle:f32)->f32 {
  let counts=period/max(0.000001,pitch)
  let x=round(-sin(angle)*counts.x)
  let y=round(cos(angle)*counts.y)
  return dot(uv,vec2(x,y))
}
// A thin, two-sided surface. A central ridge and secondary channels
// follow the chart, independently of the mesh construction direction.
pub fn leaf(uv:vec2,n:vec3,view:vec3,px:f32,pigment:vec3)->Surface {
  let facing=if dot(n,view)<0.0{-n}else{n}
  let side=abs(uv.y)
  let rib=1.0-smoothstep(0.018,0.13,side)
  let fine=1.0-smoothstep(0.0009,0.008,px)
  let veins=fine*sin(uv.x*96.0-side*8.0)
  let wax=0.18*noise.value2(uv*vec2(5.0,1.3))
  let c=pigment*(0.81+0.23*uv.x+rib*0.31+veins*0.055+wax)
  return Surface{normal:facing,albedo:c,rough:0.69-wax+side*0.09,
    height:0.00088*rib+0.000067*veins,ior:1.39,scatter:vec3(0.36,0.69,0.22),
    ao:0.76+0.24*smoothstep(0.0,0.57,uv.x)}
}

// Use the same metric profile in patch/displace and in a fragment.
// p is the undisplaced position. Axis points across the ridges. Supply
// the same normal as the original (unmodified) support, in the same space.
pub fn ridgeOffset(p:vec3,n:vec3,axis:vec3,pitch:f32,amplitude:f32)->vec3 {
 let d=max(pitch,0.000001)
 return n*(amplitude*sin((TAU/d)*dot(p,normalize(axis))))
}
// Resolved slopes tilt the normal. Variance lost to the sampling footprint
// widens GGX in alpha². Use with ridgeOffset, or alone on coarse geometry.
pub fn ridges(base:Surface,p:vec3,axis:vec3,pitch:f32,amplitude:f32,pixelSpan:f32)->Surface {
 var s=base
 let n=normalize(base.normal)
 let k=normalize(axis)*(TAU/max(pitch,0.000001))
 let projected=k-n*dot(n,k)
 let slope=projected*amplitude
 let cycles=length(projected)*pixelSpan/TAU
 let visible=1.0-smoothstep(0.18,0.50,cycles)
 if visible>0.0 {s.normal=normalize(n-slope*(visible*cos(dot(p,k))))}
 let lost=0.5*dot(slope,slope)*(1.0-visible*visible)
 let alpha=base.rough*base.rough
 s.rough=sqrt(sqrt(min(1.0,alpha*alpha+lost)))
 return s
}

// Apply a measured finish to an independently chosen pigment. 'reference'
// is the linear mean of the source. A value of 1 for relief keeps its
// original normals. A flat painted area can retain fine colour variation.
pub fn pigmented(base:Surface,n:vec3,pigment:vec3,reference:vec3,contrast:f32,relief:f32)->Surface{
  var s=base
  let relative=base.albedo/max(reference,vec3(0.0001))
  s.albedo=pigment*mix(vec3(1.0),relative,saturate(contrast))
  s.normal=normalize(mix(n,base.normal,saturate(relief)))
  return s
}
