// The camera looks horizontally at a wall of known linear radiance.
// A finite cloud lies 10–20 m ahead. The wall cuts it at the scene depth.
use s from "std/stock"
use mist from "std/volume"
use air from "std/air"
program "07.07 · 大气与局部介质" {tick_rate:60hz}
cinema {scatter:0.00004}
input metres:f32=22000.0
input altitude:f32=1000.0
input pitch:f32=0.035
input yaw:f32=0.0
input power:f32=0.36
input density:f32=0.055
input drift:f32=0.0
input variation:f32=0.0
input probe:vec2=vec2(0.0)
output opticalPath:f32=0.0
output transmittance:vec3=vec3(1.0)
output radiance:vec3=vec3(0.0)
fn solar()->vec3{return vec3(sin(yaw)*cos(pitch),sin(pitch),-cos(yaw)*cos(pitch))}
fn sunlight()->vec3{return vec3(1.0,0.82,0.60)*power}
fn wall()->vec3{return vec3(0.018,0.036,0.065)}
on tick(_dt){
  // Probe is a camera-plane slope, independent of display resolution.
  let d=normalize(vec3(probe,-1.0))
  let mu=dot(d,solar())
  opticalPath=air.column(altitude,d.y,metres/(-d.z),8000.0)
  let molecule=vec3(0.26,0.55,1.0)
  let aerosol=vec3(0.15)
  let phase=molecule*(0.75*(1.0+mu*mu))+aerosol*air.phase(mu,0.78)
  let light=sunlight()*smoothstep(-0.16,0.18,solar().y)
  let skyLayer=air.slab((molecule+aerosol)*0.00004,opticalPath,phase/(molecule+aerosol)*light+vec3(0.022))
  let depth=clamp(metres-10.0,0.0,10.0)/(-d.z)
  let scatter=vec3(0.85,0.92,1.0)*(vec3(0.045)+sunlight()*(0.175*air.phase(mu,0.45)))
  let cloud=air.slab(vec3(density),depth,scatter)
  let segment=air.combine(cloud,skyLayer)
  transmittance=segment.through
  radiance=air.resolve(segment,wall())
}
material Reference {surface(f){return Surface{normal:f.normal,unlit:true,glow:wall(),albedo:vec3(0.0)}}}
sky(_d){return vec3(0.0)}
on view(_a){
  let eye=vec3(0.0,altitude,0.0)
  camera{eye:eye,look:eye+vec3(0.0,0.0,-1.0),fov:0.927295218,range:120000.0}
  sun{dir:solar(),color:sunlight(),ambient:0.1}
  grade{bloom:0.0,vignette:0.0}
  draw s.Panel with Reference at transform(eye-vec3(0.0,0.0,metres),NO_ROTATION,vec3(metres*2.0))
  mist.render(mist.Region{center:eye-vec3(0.0,0.0,15.0),size:vec3(80.0,60.0,10.0),density:density,
    color:vec3(0.85,0.92,1.0),edge:0.0,phase:0.45,ambient:0.45,sunlight:0.7,shadows:false,
    variation:variation,scale:2.5,wind:vec3(1.0,0.0,0.0)},drift)
}
