// Signed distances from two real closed OBJ meshes. No analytic shape
// functions are used in the reconstruction.
use pair from "mesh-field-pair.wl"
use iso from "std/isosurface"
program "04.04 · Imported mesh reconstruction" {tick_rate:60hz}
mesh Tile{iso.carrier(pair.SIDE,pair.PITCH)}
input phase:f32= -1.0
input azimuth:f32=0.0
output ready:bool=false
state elapsed:f32=0.0
uniform t:f32=0.0
on start{ready=pair.bake()}
on tick(dt){elapsed+=dt}
material Skin{
  displace(v){return pair.offset(v,t)}
  surface(p){
    let d=cross(p.worldDx,p.worldDy)
    let n=if dot(d,d)>0.0{normalize(d)}else{p.view}
    return Surface{normal:if dot(n,p.view)>0.0{n}else{-n},albedo:#258798,rough:0.36,metal:0.3}
  }
}
world{
  for i in 0..pair.TILES{place Tile with Skin at translate(pair.origin(i))}
}
sky(d){return vec3(0.015,0.024,0.042)*(1.25+0.5*d.y)}
on view(_a){
  let wave=sin(elapsed*0.36)
  t=if phase<0.0{saturate(wave*wave)}else{saturate(phase)}
  camera{eye:vec3(3.2*sin(azimuth),0.0,3.2*cos(azimuth)),look:vec3(0.0),fov:0.91}
  sun{dir:vec3(0.3,0.4,0.9),color:vec3(2.2),ambient:1.1,shadow_range:7.0}
}
