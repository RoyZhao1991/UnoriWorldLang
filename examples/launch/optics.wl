// Five independently animated optical groups. All sections share +Z as
// the optical axis. The clear aperture remains open through every sleeve.
use f from "std/form"
const R:[f32;5]=[0.74,0.92,0.96,0.91,0.87]
const H:[f32;5]=[0.11,0.175,0.18,0.14,0.11]
const Z:[f32;5]=[-0.65,-0.34,0.06,0.43,0.73]
const GOLD:vec3=#e6ac68
const SILVER:vec3=#c0cdd5
const LACQUER:vec3=#222f40
fn sleeve(radius:f32,depth:f32,inner:f32){
  let a=f.ring(-depth,radius-0.024,128)
  let b=f.ring(-depth+0.024,radius,128)
  let c=f.ring(depth-0.024,radius,128)
  let d=f.ring(depth,radius-0.024,128)
  let e=f.ring(depth,inner+0.015,128)
  let g=f.ring(depth-0.015,inner,128)
  let h=f.ring(-depth,inner,128)
  f.bridge(a,b,128,true,false)
  f.bridge(b,c,128,true,false)
  f.bridge(c,d,128,true,false)
  f.bridge(d,e,128,true,false)
  f.bridge(e,g,128,true,false)
  f.bridge(g,h,128,true,false)
  f.bridge(h,a,128,true,false)
  crease(27deg)
}
mesh Sleeve[5](j){sleeve(R[j],H[j],0.59)}
mesh Accent[5](j){
  f.band(H[j]-0.029,R[j]+0.003,0.017,0.02,128)
  f.band(H[j]+0.002,R[j]-0.048,0.01,0.006,128)
  f.band(H[j]+0.002,0.635,0.01,0.01,128)
  crease(20deg)
}
mesh Skin {
  for i in 0..124 {
    let turn=axis_angle(vec3(0.0,0.0,1.0),TAU*f32(i)/124.0)
    f.bezel(transform(turn*vec3(0.964,0.0,0.0),turn,vec3(1.0)),vec3(0.016,0.017,0.121),0.007,0.004,3)
  }
  crease(40deg)
}
mesh Engraved {
  for i in 0..80{
    let rot=axis_angle(vec3(0.0,0.0,1.0),TAU*f32(i)/80.0)
    let h=if i%10==0{0.044}else{if i%5==0{0.032}else{0.013}}
    f.box(rot*vec3(0.797-h,0.0,0.114),vec3(h,if i%10==0{0.011}else{0.004},0.003),rot)
  }
  crease(25deg)
}
mesh Iris{
  for i in 0..7{
    let rot=axis_angle(vec3(0.0,0.0,1.0),TAU*f32(i)/7.0)
    let z=0.001*f32(i)
    let a=vert(rot*vec3(0.2,0.07,z))
    vert(rot*vec3(0.55,-0.39,z))
    vert(rot*vec3(0.65,0.2,z))
    vert(rot*vec3(0.31,0.43,z))
    quad(a,a+1,a+2,a+3)
  }
}
mesh Glass {
  let start=vert_full(vec3(0.0,0.0,0.143),vec3(0.0,0.0,1.0),vec2(0.5))
  for j in 0..18{
    let r=0.598*f32(j+1)/18.0
    for i in 0..96{
      let a=TAU*f32(i)/96.0
      let xy=r*vec2(cos(a),sin(a))
      let q=vert_full(vec3(xy,0.143-0.38*r*r),normalize(vec3(0.76*xy,1.0)),vec2(0.5)+xy*0.8)
      if j==0{tri(start,q,start+1+(i+1)%96)}
    }
    if j>0{f.bridge(start+1+96*(j-1),start+1+96*j,96,true,true)}
  }
}
material Alloy{
  surface(s){
    let a=atan2(s.local.x,s.local.y)
    let z=s.local.z
    let turns=sin(680.0*z+1.2*sin(13.0*a))
    let cut=0.5+0.5*turns
    return Surface{normal:s.normal,albedo:s.tint.xyz*(0.88+0.12*cut),rough:0.24+0.08*cut,metal:0.91,clearcoat:0.15}
  }
}
material Blade two_sided{
  surface(s){return Surface{normal:s.normal,albedo:#354452,rough:0.44,metal:0.83}}
}
material Coating blend two_sided{
  surface(s){
    let k=abs(dot(s.normal,s.view))
    let edge=1.0-k
    let r=length(s.local.xy)
    let halo=0.46+0.45*cos(38.0*r+5.0*k)
    let blue=mix(#122841,#274665,halo)
    let tint=mix(blue,#108887,smoothstep(0.2,0.99,edge))
    let flare=1.0-smoothstep(0.036,0.061,length(s.local.xy-vec2(0.22,0.185)))
    return Surface{normal:s.normal,albedo:tint,rough:0.067,opacity:0.48+edge*0.39,clearcoat:0.8,
      glow:tint*(0.08+halo*0.22)+flare*vec3(0.16,0.58,0.47)}
  }
}
pub fn shift(j:i32,expand:f32)->vec3{
  return vec3(0.0,0.0,0.56*f32(j-2)*expand)
}
pub part Objective(expand:f32,skin:vec3){
  for j in 0..5{
    let p=translate(shift(j,expand)+vec3(0.0,0.0,Z[j]))
    let pigment=if j==0{SILVER}else{if j==1{skin}else{LACQUER}}
    place Sleeve[j] with Alloy at p tint vec4(pigment,1.0)
    place Accent[j] with Alloy at p tint vec4(if j%2==0{GOLD}else{SILVER},1.0)
    if j==2{
      place Skin with Alloy at p tint vec4(skin,1.0)
      place Iris with Blade at p
    }else{
      place Glass with Coating at p
    }
    if j==4{place Engraved with Alloy at p tint vec4(GOLD,1.0)}
  }
}
