// The camera sees the three GPU tables only through the mirror.
// 1 changes the glass, 2 the veil, 3 the emitter. R resets all three.
use s from "std/stock"
use form from "std/form"
program "07.03 · GPU spectrum in a mirror" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
  reflectionLayers:3,rayTriangles:18,curve:"linear"}
state controls:vec4=vec4(0.0)
storage knobs:[vec4;1] from controls
storage dye:[vec4;257]
storage veil:[f32;129]
storage panel:[vec4;193]
on key "Digit1" down {controls.x=1.0-controls.x}
on key "Digit2" down {controls.y=1.0-controls.y}
on key "Digit3" down {controls.z=1.0-controls.z}
on key "KeyR" down {controls=vec4(0.0)}

fn tintAt(i:i32)->vec4{
  let u=f32(i)/256.0
  let v=if knobs[0].x>0.5 {1.0-u} else {u}
  return vec4(0.05+0.54*v,0.08+0.42*v*(1.0-v),0.42*(1.0-v),1.0)
}
fn opacityAt(i:i32)->f32{
  let t=f32(i)/128.0
  let band=0.5+0.5*cos(6.0*TAU*t)
  return if knobs[0].y>0.5 {0.1+0.72*band} else {0.08+0.25*t}
}
compute seedDye(i) start -> dye {return tintAt(i)}
compute seedVeil(i) start -> veil {return opacityAt(i)}
compute stain(i) tick -> dye {return tintAt(i)}
compute weave(i) tick -> veil {return opacityAt(i)}
compute spectrum(i) frame -> panel {
  let t=f32(i)/192.0
  let w=0.5+0.5*sin(3.0*TAU*t)
  let rgb=vec3(0.14+0.74*t,0.12+0.58*w,0.91-0.66*t)
  return vec4(if knobs[0].z>0.5 {rgb.yzx} else {rgb},1.0)
}

mesh Cell {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}
}
fn loss(u:f32)->vec3 {
  let t=clamp(u,0.0,1.0)*256.0
  let i=i32(t)
  return mix(dye[i].xyz,dye[i+1].xyz,t-f32(i))
}
fn pigment(p:vec3)->vec3{return loss(0.5+0.26*p.x)}
material Glass medium two_sided {
  surface(f){
    return Medium{normal:f.normal,ior:1.0,boundary:true,rough:0.0,absorption:pigment(f.world)}
  }
}
fn cover(y:f32)->f32{
  let t=clamp(0.5+0.34*y,0.0,1.0)*128.0
  let i=i32(t)
  return mix(veil[i],veil[i+1],t-f32(i))
}
material Film blend {
  surface(f){
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.88,0.48,0.09),
      opacity:cover(f.world.y)}
  }
}
fn emission(p:vec3)->vec3 {
  let t=clamp(0.5+0.15*(p.x-0.38*p.y),0.0,1.0)*192.0
  let i=i32(t)
  return mix(panel[i].xyz,panel[i+1].xyz,t-f32(i))
}
material Screen {
  surface(f){
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:emission(f.world)}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.0)) radiance vec3(0.0)
  place Cell with Glass at transform(vec3(0.0,0.0,5.0),NO_ROTATION,vec3(6.0,5.0,1.0))
  place s.Panel with Film at transform(vec3(0.0,0.0,7.0),yaw(180deg),vec3(12.0))
  place s.Panel with Screen at transform(vec3(0.0,0.0,8.0),yaw(180deg),vec3(12.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.39479112}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}
