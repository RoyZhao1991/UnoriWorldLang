// A watertight ball opens into a torus. The gold card behind the solid
// is only visible through the new hole. All regions use the same field.
use iso from "std/isosurface"
use f from "reconstruction-field.wl"
use stock from "std/stock"
program "04.04 · Continuous reconstruction" {tick_rate:60hz}
mesh Tile{iso.carrier(f.SIDE,f.PITCH)}
input phase:f32= -1.0
input azimuth:f32=0.0
input contrast:bool=false
state elapsed:f32=0.0
uniform t:f32=0.0
on tick(dt){elapsed+=dt}
material Skin{
  displace(v){
    let p=f.section(v.world-v.local,i32(v.uv.x),t)
    return iso.corner(p,i32(v.uv.y))-v.world
  }
  surface(p){
    let g=f.gradient(p.world,t)
    let axis=if dot(g,g)>0.000000000001{normalize(g)}else{vec3(0.0,0.0,1.0)}
    let line=smoothstep(0.92,1.0,cos(p.world.y*43.0+4.0*p.world.x))
    return Surface{normal:axis,albedo:mix(#168d9d,#95e8dd,line*0.28),rough:0.32,metal:0.24}
  }
}
sky(d){return vec3(0.013,0.025,0.046)*(1.4+0.5*d.y)}
on view(_a){
  // Enlarge the same backplate for measuring the silhouette.
  draw stock.Panel with stock.Lamp at transform(vec3(0.0,0.0,-1.4),NO_ROTATION,vec3(if contrast{20.0}else{0.62})) tint vec4(2.2,0.52,0.04,1.0)
  let wave=sin(elapsed*0.36)
  t=if phase<0.0{saturate(wave*wave)}else{saturate(phase)}
  for i in 0..f.TILES*f.TILES*f.TILES{
    let o=f.origin(i)
    if f.possible(o,t){draw Tile with Skin at translate(o)}
  }
  camera{eye:vec3(3.0*sin(azimuth),0.0,3.0*cos(azimuth)),look:vec3(0.0),fov:0.927295218}
  grade{bloom:0.0,vignette:0.0}
  sun{dir:vec3(0.34,0.5,0.96),color:vec3(2.3),ambient:1.35,shadow_range:8.0}
}
