// Three 120 m terrain cells. 300 m/s along X, reversing at either end.
// Each tick travels 5 m. Request the next cell 4 ticks before drawing it.
program "Tidal shelf" {tick_rate:60hz,lod_px:0.25}
universe {geometryBytes:325000,adaptive:false}
const CELLS:i32=3
const WIDTH:f32=120.0
const REACH:f32=96.0
const SPEED:f32=300.0
const LEAD:f32=4.0/60.0

mesh District[CELLS](k){
  let n=48
  for j in 0..n+1{
    for i in 0..n+1{
      let u=f32(i)/f32(n)
      let v=f32(j)/f32(n)
      let phase=f32(k)*2.2
      let ripple=sin(42.0*u+8.0*v+phase)*cos(28.0*v-5.0*u)
      let ridge=sin(16.0*v+4.0*sin(8.0*u+phase))
      let h=4.0*u*(1.0-u)*(1.2*ripple+2.8*ridge)
      vert(vec3((u-0.5)*WIDTH,h,(v-0.5)*90.0))
    }
  }
  for j in 0..n{for i in 0..n{
    let a=j*(n+1)+i
    quad(a,a+n+1,a+n+2,a+1)
  }}
  seal()
}
material Shelf{
  surface(f){
    let h=smoothstep(-3.0,3.0,f.world.y)
    let light=0.26+0.74*max(0.0,dot(f.normal,normalize(vec3(-0.6,0.7,0.24))))
    let coast=mix(vec3(0.014,0.11,0.18),vec3(0.14,0.73,0.64),h)
    let c=mix(coast,vec3(1.0,0.85,0.53),smoothstep(2.1,3.9,f.world.y))
    return Surface{albedo:vec3(0.0),normal:f.normal,unlit:true,glow:c*light}
  }
}
state want:[bool;CELLS]=[false;CELLS]
state status:[i32;CELLS]=[0;CELLS]
reside District when want -> status
state leg:i32=0
state x:f32=0.0
state speed:f32=SPEED
output previous:vec3=vec3(0.0)

fn inRange(i:i32,eye:f32)->bool{return abs(f32(i)*WIDTH-eye)<=REACH}
fn plan(){
  let ahead=x+speed*LEAD
  for i in 0..CELLS{
    want[i]=inRange(i,x) || inRange(i,ahead)
  }
}
on start{plan()}
on tick(_dt){
  previous=vec3(f32(status[0]),f32(status[1]),f32(status[2]))
  leg=(leg+1)%96
  let offset=if leg<=48 {leg} else {96-leg}
  x=f32(offset)*SPEED/60.0
  if leg==48{speed= -SPEED}
  if leg==0{speed=SPEED}
  plan()
}
on view(_alpha){
  camera{eye:vec3(x,32.0,8.0),look:vec3(x,0.0,0.0),fov:50deg,range:160.0}
  for i in 0..CELLS{
    // The built-in coarse level stays drawable, even with a late or failed page.
    if inRange(i,x){
      draw District[i] with Shelf at transform(vec3(f32(i)*WIDTH,0.0,0.0),NO_ROTATION,vec3(1.0))
    }
  }
}
