// A fixed geodetic origin and a moving eye. Each ruler is fixed in metres.
// Adjacent rulers exchange contrast continuously as their projected size changes.
use p from "std/planet" with {BLOCK:1.0}
use s from "std/stock"
program "03.03 · Nested rulers" {tick_rate:120hz}
const origin:p.Address=p.Address{x:240000000,y:-120000000,z:95000000}
state n:i32=0
state metres:f32=0.000001
state eye:p.Address=p.Address{}
state image:Transform=Transform{}
state stop:i32=0
state fade:f32=0.0
state witness:vec3=vec3(0.0)
fn measure(){
  let u=f32(min(n,2880-n))/1440.0
  metres=p.units(0.000001,10000.0,u)
  eye=p.move(origin,vec3(0.0,0.0,4.0*metres))
  let lens=p.Frame{anchor:eye,unit:metres}
  image=p.resolve(lens,p.Frame{anchor:origin})
  witness=p.local(lens,p.move(origin,vec3(1.25,0.0,0.75)*metres))
  // Neighbouring grids differ by one octave.
  let octave=log(metres)/log(2.0)
  stop=i32(floor(octave))
  fade=smoothstep(0.0,1.0,octave-f32(stop))
}
on start{measure()}
on tick(_dt){n=(n+1)%2880;measure()}
material Ink display {surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal}}}
fn panel(pos:vec3,size:vec2,col:vec3){
  draw s.Panel with Ink at Transform{pos:pos,scale:vec3(size,1.0)} tint vec4(col,1.0)
}
fn ruler(level:i32,weight:f32,side:f32){
  let span=pow(2.0,f32(level))*image.scale.x
  let chroma=if side>0.0 {#53b2ff} else {#8588d6}
  let shade=chroma*weight
  // The layers use separate tracks to keep coincident depth out of the fade.
  for i in 0..17{
    let x=f32(i-8)*span*0.44
    let h=if i%4==0 {0.55} else {0.22}
    panel(image.pos+vec3(x,side*1.1,0.0),vec2(0.055*span,h),shade)
  }
}
on view(_a){
  camera{eye:vec3(0.0),look:vec3(0.0,0.0,-1.0),fov:60deg,near:0.02,range:100.0}
  let side=if stop%2==0 {1.0} else {-1.0}
  ruler(stop,1.0-fade,side)
  ruler(stop+1,fade,-side)
  panel(witness,vec2(0.20),#00ff00)
  // Draw front first, then back. Visibility depends on depth, not draw order.
  panel(image.pos+vec3(0.0,0.0,0.25),vec2(0.32),#ff0000)
  panel(image.pos,vec2(0.60),#0000ff)
}
