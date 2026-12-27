use fx from "effects.wl"
use mat from "../matter/surface.wl"
use cmp from "compare.wl"
use n from "std/noise"
use shapes from "../../../shared/shapes.wl"
use form from "std/form"
use kit from "std/stock"
use maps from "../shared/surfaces.wl"
pub const SOL:vec3=vec3(-0.19,0.158,-0.956)

pub fn atmosphere(d:vec3)->vec3{
  let h=max(d.y,0.0)
  let a=max(0.0,dot(d,normalize(SOL)))
  let haze=pow(a,11.0)
  let horizon=mix(#91a8c1,#fed39a,haze)
  var sky=mix(horizon,#405878,smoothstep(0.0,0.67,pow(h,0.79)))*0.91
  let q=d.xz/(0.08+h)
  let v=n.fbm2(q*vec2(1.18,2.4)+vec2(0.34,18.3),5)
  let core=n.fbm2(q*vec2(1.18,2.4)+vec2(0.36,18.43),3)
  let opacity=smoothstep(0.36,0.69,v)*smoothstep(0.012,0.19,h)
  let scatter=mix(#52637d,#ffe7c0,saturate(0.17+1.35*haze+4.0*(v-core)))
  sky=mix(sky,scatter*mix(1.2,0.39,smoothstep(0.48,0.81,v)),opacity)
  sky+=vec3(1.0,0.52,0.19)*(haze*0.37+pow(a,280.0)*2.3+smoothstep(0.99994,0.999988,a)*39.0)*(1.0-opacity*0.86)
  return mix(#314555,sky,smoothstep(-0.12,0.002,d.y))
}
// Nested ranges with independently lit ridgelines. The same height function
// anchors the trees and the vertices, in metres.
fn elevation(x:f32,z:f32,k:i32)->f32{
  let seed=f32(k)*21.7
  let near=if k==0{1.0}else{0.0}
  let p=vec2(x,z)
  let freq=0.052+0.047*near
  let h=n.fbm2(p*freq+vec2(seed),6)
  let ridge=1.0-abs(n.fbm2(p*freq*1.97-vec2(seed),4)*2.0-1.0)
  let edge=abs(x+z*(-0.29)+3.2*sin(seed+z*0.38))
  let narrow=if k==0{smoothstep(2.0,20.0,edge)}else{smoothstep(1.0,34.0,edge)}
  let scale=if k==0{10.7}else{17.0+f32(k)*7.2}
  let shore=if k==0{smoothstep(0.0,9.0,-z-7.5+3.2*sin(x*0.34))}else{smoothstep(0.0,17.0,-z-16.0*f32(k))}
  return (h*h*1.97+0.22*ridge)*scale*shore*(0.08+0.92*narrow)-1.5
}
mesh Ridge[4](k){
  let nx=256
  let nz=66
  let d=f32(k)
  for j in 0..nz+1{for i in 0..nx+1{
    let x=(f32(i)/f32(nx)-0.5)*(65.0+d*40.0)
    let z= -3.0-16.0*d-f32(j)/f32(nz)*(20.0+6.0*d)
    vert(vec3(x,elevation(x,z,k),z))
    if j>0 && i>0{
      let v=j*(nx+1)+i
      quad(v-nx-2,v-nx-1,v,v-1)
    }
  }}
}
material Mountain{
  surface(f){
    let p=f.world
    let s=n.fbm3(p*vec3(0.8,1.4,0.88),3)
    let plane=vec2(p.x+0.51*p.z,p.y+0.24*p.z)
    let vein=n.fbm2(plane*vec2(5.6,1.46)+vec2(3.8*s),3)
    let ledge=n.fbm2(plane*vec2(1.4,5.7)+vec2(vein),3)
    let slope=normalize(f.normal+vec3(vein-0.5,ledge-0.5,s-0.5)*0.71)
    let angle=slope.y
    let snow=smoothstep(8.8,11.2,p.y+5.3*s+angle*1.63+2.81*ledge-4.35)*smoothstep(0.27,0.79,angle+vein*0.29)
    let granite=mix(#141d2c,#968672,vein*0.8+0.2*s)*mix(0.4,1.27,ledge)
    let forest=mix(#081a1a,#293731,s*s)
    let pigment=mix(granite,forest,smoothstep(0.34,0.76,angle)*(1.0-smoothstep(2.6,7.3,p.y)))
    return Surface{normal:slope,albedo:mix(pigment,#d4dbea,snow),rough:0.87}
  }
}
mesh Fir[4](seed){
  shapes.cylinder(vec3(0.0,-0.45,0.0),0.043,0.007,3.34,6)
  // The old leader stopped 40 cm below the highest sprays. Support both
  // finishes with the same narrow extension and secondary branch stems.
  shapes.cylinder(vec3(0.0,2.88,0.0),0.0071,0.0013,0.478,6)
  for j in 0..91{
    let a=f32(j)*2.39996+f32(seed)
    let u=f32(j)/91.0
    let r=(1.0-u)*(0.41+0.36*n.hash(j+seed*78))+0.066
    let root=vec3(0.0,0.19+3.1*u,0.0)
    let d=vec3(cos(a),0.0,sin(a))*r
    let e=vec3(-sin(a),0.0,cos(a))*r*0.23
    let bend=vec3(0.0,-r*(0.54+0.35*n.hash(j+seed+9)),0.0)
    let c0=root+vec3(0.0,0.092,0.0)
    let axis=normalize(vec3(-sin(a),0.0,cos(a)))
    let span0=axis*(0.004+0.006*(1.0-u))
    let start=vert(c0-span0)
    vert(c0+span0)
    vert(c0+d*0.46+bend*0.492)
    tri(start,start+1,start+2)
    let cross0=vec3(0.0,0.003+0.005*(1.0-u),0.0)
    let base=vert(c0-cross0)
    vert(c0+cross0)
    vert(c0+d*0.46+bend*0.492)
    tri(base,base+1,base+2)
    for k in 0..6{
      let t=0.11+f32(k)*0.146
      let mid=c0+d*t+bend*t*(1.63-1.19*t)
      let spread=n.hash(k+17*j+117*seed)
      let span=e*(1.61-t)*(0.68+spread)
      let rim=mid+d*0.166+bend*0.24
      // Preserve original positions and generated normals. Zero UV is cork.
      let b=vert_full(mid,vec3(0.0),vec2(2.0,0.0))
      vert_full(rim+span,vec3(0.0),vec2(2.5,1.0))
      vert_full(rim+d*0.18-bend*0.21,vec3(0.0),vec2(3.0,0.0))
      vert_full(rim-span,vec3(0.0),vec2(2.5,-1.0))
      tri(b,b+1,b+2);tri(b,b+2,b+3)
    }
  }
}
material Needles two_sided{
  surface(f){
    let a=n.value3(f.world*7.1)
    let tint=f.tint.xyz*mix(0.58,1.65,a)
    let normal=normalize(vec3(0.0,1.3,0.0)+f.normal)
    let original=Surface{albedo:tint,normal:normal,rough:0.81,ao:0.57+0.36*saturate(f.local.y*0.31)}
    let chart=f.uv-vec2(2.0,0.0)
    let pattern=mat.sampleCluster(chart)
    if cmp.old(f){return original}
    let p=f.local
    if f.uv.x<1.0{
      let base=1.0-smoothstep(0.03,0.36,p.y)
      return mat.cork(f,p,mix(#3b2117,#956744,a),base*0.59+cmp.absorbed*0.39,0.0)
    }
    let young=saturate(length(p.xz)*1.55+p.y*0.29+0.43*a-0.33)
    let plasma=mix(#102c26,#94a452,young*young)
    let dye=mix(f.tint.xyz*1.29,plasma,0.49)*(0.72+0.66*a)
    let beads=cmp.rain*0.26*smoothstep(0.39,0.88,a)
    var leaf=mat.tissue(f,chart,dye,1.0-young,beads,pattern)
    if fx.optics && fx.strength>0.5{leaf.diffusion=vec3(0.0013,0.004,0.001);leaf.wall=0.00044}
    return fx.dusting(f,leaf,0.51+0.37*a)
  }
}
mesh Shale[3](k){shapes.ball(vec3(0.0),1.0,32,0.56,f32(k)*1.67+1.5)}
material Granite{
  surface(f){
    let uv=f.world.xz*0.69+vec2(0.29,0.77)*f.world.y
    var a=maps.mineral(f,uv,1.36)
    let p=n.fbm3(f.world*3.6,3)
    let dry=smoothstep(0.01,0.23,f.world.y+p*0.084)
    let tone=mix(#272d36,#b8ad99,p)*mix(0.29,1.0,dry)
    a.albedo=tone*mix(0.47,1.62,a.rough)*a.ao
    a.metal=0.0
    a.rough=0.24+0.63*dry
    a.clearcoat=1.0-dry
    return fx.dusting(f,a,f.normal.y)
  }
}
material Bed{
  surface(f){
    let p=f.world
    let a=n.fbm2(p.xz*1.72,3)
    return Surface{albedo:mix(#253c33,#b09363,a),normal:f.normal}
  }
}
pub part Shore(){
  for k in 0..4{place Ridge[k] with Mountain at translate(vec3(0.0))}
  for i in 0..710{
    let x=n.hash(i*77)*49.0-24.5
    let z= -8.4-14.0*n.hash(i*61)
    let h=elevation(x,z,0)
    let r=0.33+n.hash(i+153)*0.87
    if h>0.04 && h<7.2{
      place Fir[i%4] with Needles at transform(vec3(x,h-0.07,z),yaw(f32(i)),vec3(r)) tint vec4(mix(#061419,#324834,n.hash(i+236)),1.0)
    }
  }
  for i in 0..72{
    let x=if i<32{-13.1+1.99*n.hash(i)}else{7.4+3.8*n.hash(i)}
    let z= -f32(i%32)*0.55+2.1
    let r=0.51+n.hash(i+734)*1.47+0.125*abs(z)
    place Shale[i%3] with Granite at transform(vec3(x,-0.14,z),yaw(f32(i)),vec3(1.14*r,0.73*r,0.93*r))
    if i%2==1{
      place Fir[i%4] with Needles at transform(vec3(x,0.27*r,z),yaw(f32(i)),vec3(r*0.69)) tint vec4(#142d26,1.0)
    }
  }
  for i in 0..172{
    let j=f32(i%76)
    let x=if i<86{-10.6+1.15*n.hash(i)}else{5.87+1.46*n.hash(i)}
    let r=0.26+0.87*n.hash(i+95)
    place Shale[i%3] with Granite at transform(vec3(x,-0.15,2.68-j*0.19),yaw(f32(i)),vec3(r,0.76*r,r))
  }
  for i in 0..56{
    let p=vec3(n.hash(i+125)*8.3-6.7,-1.65,1.74+n.hash(i+116)*6.6)
    let r=0.36+0.84*n.hash(i+245)
    place Shale[i%3] with Granite at transform(p,yaw(f32(i)),vec3(r))
  }
  place kit.Block with Bed at transform(vec3(0.0,-2.89,2.2),axis_angle(vec3(1.0,0.0,0.0),-0.113),vec3(22.0,0.24,17.6))
}
