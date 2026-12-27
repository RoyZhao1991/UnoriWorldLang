// Site coordinates are metres. The ground floor opens towards +Z.
use form from "std/form"
use shapes from "../shared/shapes.wl"
use n from "std/noise"

pub const DECK:f32=0.82
pub const BASE:f32=5.6
pub const COUNT:i32=6
pub const PITCH:f32=3.9
pub fn valid(levels:i32,pitch:f32)->bool {
  return levels>=3 && levels<=9 && pitch>=3.2 && pitch<=5.0
}
pub fn supports(span:f32)->bool {return span>=7.0}
pub const ENTRY:f32=7.3
pub fn floorY(i:i32,pitch:f32)->f32{return BASE+f32(i)*pitch}
pub fn angle(i:i32)->f32{return 0.072*f32(i)}
pub fn floorFrame(i:i32,pitch:f32)->Transform{
  return transform(vec3(0.0,floorY(i,pitch),0.0),yaw(angle(i)),vec3(1.0))
}
fn roundedSlab(w:f32,d:f32,h:f32,r:f32){
  form.bezel(transform(vec3(0.0),axis_angle(vec3(1.0,0.0,0.0),-90deg),vec3(1.0)),vec3(w,d,h),r,min(0.066,h*0.4),9)
}
pub mesh Floor {roundedSlab(15.5,10.1,0.27,4.2)}
pub mesh Rail {roundedSlab(15.51,10.11,0.044,4.22)}
pub mesh Window {roundedSlab(12.9,7.7,0.5,3.6)}
pub mesh Terrace {roundedSlab(22.0,17.0,0.48,5.5)}
pub mesh Lobby {
  for i in 0..2{
    let side=f32(i)*2.0-1.0
    form.box(vec3(side*12.62,2.34,0.0),vec3(0.17,2.34,7.5),NO_ROTATION)
    for j in 0..8{
      form.box(vec3(side*(4.2+f32(j)*1.11),2.32,-5.92),vec3(0.16,2.32,0.28),yaw(side*0.54))
    }
  }
  form.box(vec3(0.0,2.36,-7.53),vec3(12.7,2.36,0.17),NO_ROTATION)
}
pub mesh Crown {
  for i in 0..21{
    let x=f32(i-10)*0.85
    form.box(vec3(x,0.52,-1.4),vec3(0.18,0.36,4.5),NO_ROTATION)
  }
}
pub mesh Fins[2](variant){
  for i in 0..2{
    let sign=f32(i)*2.0-1.0
    for k in 0..22{
      let x=f32(k)*0.86-9.03
      if variant==0 {
        form.box(vec3(x,0.0,8.38*sign),vec3(0.046,0.5,0.61),yaw(0.37+0.36*sin(x*0.53)))
      } else {
        let slope=if k%2==0{0.31}else{-0.31}
        form.rod(vec3(x-slope,-0.51,8.68*sign),vec3(x+slope,0.51,8.68*sign),0.058,0.058,8)
      }
    }
    for k in 0..10{
      let z=f32(k)*0.86-3.87
      form.box(vec3(13.7*sign,0.0,z),vec3(0.51,0.5,0.042),yaw(0.24*sign))
    }
    for k in 0..16{
      let a=(f32(k)+0.5)*PI/16.0
      let radial=vec3(sin(a)*sign,0.0,cos(a))
      let origin=vec3(9.3*sign,0.0,if k<8{4.11}else{-4.11})
      form.box(origin+radial*4.4,vec3(0.045,0.5,0.54),yaw(sign*a))
    }
  }
}
pub mesh Grove {
  for i in 0..7{
    let theta=f32(i)*2.39996
    let r=if i==0{0.0}else{0.78+0.21*sin(theta*6.5)}
    shapes.ball(vec3(cos(theta)*r,3.4+0.51*cos(theta*5.1),sin(theta)*r),1.16,10,0.3,theta)
  }
}
pub mesh Trunk {
  shapes.cylinder(vec3(0.0),0.16,0.084,3.1,8)
  for i in 0..5{
    let a=f32(i)*2.39996
    form.rod(vec3(0.0,1.66,0.0),vec3(cos(a),3.2,sin(a)),0.074,0.04,6)
  }
}
pub mesh Stand {shapes.cylinder(vec3(0.0),1.06,1.06,0.61,64)}
pub mesh Halo {shapes.band(1.07,0.013,0.024,70)}
pub mesh Seed {shapes.ball(vec3(0.0),1.0,12,0.0,0.0)}
pub mesh Drop {shapes.ball(vec3(0.0),1.0,40,0.0,0.0)}
fn knot(t:f32)->vec3{
  let r=0.72+0.23*cos(3.0*t)
  return vec3(sin(2.0*t)*r,cos(2.0*t)*r,0.32*sin(3.0*t))
}
pub mesh Exhibit{
  var first=0
  var prev=0
  for i in 0..120{
    let t=TAU*f32(i)/120.0
    let ring=form.loopAt(knot(t),knot(t+0.0005)-knot(t-0.0005),vec3(0.0,0.0,1.0),0.143,18)
    if i==0{first=ring}else{form.bridge(prev,ring,18,true,false)}
    prev=ring
  }
  form.bridge(prev,first,18,true,false)
}
fn stroke(a:vec2,b:vec2){
  form.rod(vec3(a,0.0),vec3(b,0.0),0.047,0.047,10)
}
// Solid, lit lettering. All three letters are built in the same local frame.
pub mesh Bay {
  stroke(vec2(-1.26,0.0),vec2(-1.26,1.0))
  for i in 0..2{
    let y=f32(i)*0.5
    stroke(vec2(-1.26,y),vec2(-0.92,y))
    stroke(vec2(-0.92,y),vec2(-0.72,y+0.12))
    stroke(vec2(-0.72,y+0.12),vec2(-0.72,y+0.38))
    stroke(vec2(-0.72,y+0.38),vec2(-0.92,y+0.5))
    stroke(vec2(-0.92,y+0.5),vec2(-1.26,y+0.5))
  }
  stroke(vec2(-0.44,0.0),vec2(-0.08,1.0))
  stroke(vec2(-0.08,1.0),vec2(0.28,0.0))
  stroke(vec2(-0.32,0.34),vec2(0.16,0.34))
  stroke(vec2(0.51,1.0),vec2(0.86,0.54))
  stroke(vec2(1.21,1.0),vec2(0.86,0.54))
  stroke(vec2(0.86,0.54),vec2(0.86,0.0))
}
pub fn towerAt(i:i32)->vec3{
  let x=f32(i%15-7)*21.0+6.0*(n.hash(9*i+3)-0.5)
  let z=f32(i/15)*(-21.0)-43.0-4.0*n.hash(2*i)
  let height=(9.0+63.0*pow(n.hash(i*37),1.8))*(0.4+0.65*smoothstep(22.0,96.0,abs(x)))
  return vec3(x,height*0.5,z)
}
pub fn towerSize(i:i32)->vec3{
  return vec3(5.0+n.hash(i+55)*3.3,towerAt(i).y,5.5+n.hash(i+19)*2.8)
}
