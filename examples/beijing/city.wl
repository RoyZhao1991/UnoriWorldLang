// A miniature, not a surveyed map. Architectural forms are composed in local metres.
use f from "std/form"
use n from "std/noise"
use s from "std/stock"
use p from "std/profile"
const UP:vec3=vec3(0.0,1.0,0.0)
const GOLD:vec3=#fdbe68
const ICE:vec3=#78dcef
const INK:vec3=#154060
const IVORY:vec3=#f4e5c2
const COPPER:vec3=#c27035
const PLUM:vec3=#781f19
const JADE:vec3=#08768a
pub uniform pulse:f32=0.0
fn rotateX(a:f32)->quat{return axis_angle(vec3(1.0,0.0,0.0),a)}
fn rotateZ(a:f32)->quat{return axis_angle(vec3(0.0,0.0,1.0),a)}

material Alloy{
  surface(q){
    return Surface{albedo:q.tint.xyz,normal:q.normal,rough:0.25,metal:0.7,clearcoat:0.38}
  }
}
material Porcelain{
  surface(q){
    return Surface{albedo:q.tint.xyz,normal:q.normal,rough:0.36,metal:0.16,clearcoat:0.4}
  }
}
material Office{
  surface(q){
    let w=q.world
    let k=if abs(q.normal.x)>abs(q.normal.z){w.z}else{w.x}
    let a=vec2(k*12.0,w.y*13.0)
    let i=floor(a)
    let t=fract(a)
    let lit=n.hash2(i32(i.x),i32(i.y))
    let frame=smoothstep(0.06,0.13,t.x)*(1.0-smoothstep(0.86,0.94,t.y))
    let glass=frame*(1.0-smoothstep(0.6,0.92,abs(q.normal.y)))
    let onAir=smoothstep(0.42,0.95,lit)
    let col=mix(#90cff6,#ffcd81,smoothstep(0.83,0.91,lit))
    let edge=1.0-abs(dot(q.view,q.normal))
    let emission=col*glass*onAir*(0.36+0.32*edge)
    return Surface{albedo:mix(q.tint.xyz*1.85,q.tint.xyz*0.47,glass),normal:q.normal,metal:0.57,rough:0.24,clearcoat:0.85,glow:emission+edge*edge*#2e8aa8*0.6}
  }
}
material Plaza{
  surface(q){
    let v=q.world.xz
    let r=length(v)
    let crossLine=abs(fract(v*1.6+vec2(0.5))-vec2(0.5))
    let grid=1.0-smoothstep(0.0,0.016,min(crossLine.x,crossLine.y))
    let rings=1.0-smoothstep(0.0,0.012,abs(fract(1.38*r)-0.5))
    let trace=pow(saturate(1.0-abs(fract(r*0.16-pulse*0.055)-0.5)*7.0),3.0)
    let inner=1.0-smoothstep(3.9,6.7,r)
    return Surface{normal:q.normal,albedo:mix(#01111e,#083249,inner),metal:0.2,rough:0.63,
      glow:ICE*(grid*0.08+rings*0.16+trace*(0.09+grid*0.44))*inner}
  }
}
material Fibre{
  surface(q){
    let t=fract(q.uv.x-q.tint.w-0.17*pulse)
    let spark=pow(1.0-abs(t-0.5)*2.0,12.0)
    return Surface{unlit:true,albedo:vec3(0.0),normal:q.normal,glow:q.tint.xyz*(0.28+spark*4.0)}
  }
}
mesh Cylinder{f.rod(vec3(0.0,-1.0,0.0),UP,1.0,1.0,96);crease(33deg)}
mesh Cap{f.rod(vec3(0.0),UP,1.0,0.93,96);crease(24deg)}
mesh Jewel{f.rod(vec3(0.0),UP,1.0,0.02,32)}
mesh Zun{
  var old=0
  for j in 0..29{
    let v=f32(j)/28.0
    let r=0.393+0.15*pow(abs(v*2.0-1.0),2.0)
    let a=f.section(transform(vec3(0.0,v*5.34,0.0),rotateX(-90deg),vec3(1.0)),vec2(r),r*0.29,5)
    if j>0{f.bridge(old,a,24,true,false)}else{f.cap(a,24,true)}
    old=a
  }
  f.cap(old,24,false)
  crease(38deg)
}
mesh Ribs{
  for j in 0..16{
    let t=TAU*f32(j)/16.0
    let a=vec2(sin(t),cos(t))
    let point=a/max(abs(a.x),abs(a.y))
    if j%4!=2{
      var last=vec3(0.0)
      for i in 0..15{
        let v=f32(i)/14.0
        let r=0.396+0.15*pow(abs(v*2.0-1.0),2.0)
        let at=vec3(point.x*r,v*5.34,point.y*r)
        if i>0{f.rod(last,at,0.008,0.008,6)}
        last=at
      }
    }
  }
}
mesh Crown{
  for j in 0..3 {
    let h=5.245+0.042*f32(j)
    let tr=transform(vec3(0.0,h,0.0),rotateX(-90deg),vec3(1.0))
    f.bezel(tr,vec3(0.556,0.556,0.012),0.155,0.007,6)
  }
  crease(35deg)
}
mesh Roof {
  var a=0
  for j in 0..15{
    let v=f32(j)/14.0
    let radius=1.0-0.79*v
    let height=0.04+v*v*0.38+0.18*v
    let b=f.ellipse(transform(vec3(0.0,height,0.0),rotateX(-90deg),vec3(1.0)),vec2(radius),96)
    if j>0{f.bridge(a,b,96,true,false)}else{f.cap(b,96,true)}
    a=b
  }
  f.cap(a,96,false)
  crease(28deg)
}
mesh Tiles{
  for i in 0..64{
    let dir=vec3(cos(TAU*f32(i)/64.0),0.0,sin(TAU*f32(i)/64.0))
    var last=dir+0.04*UP
    for j in 1..5{
      let v=f32(j)/4.0
      let at=(1.0-0.79*v)*dir+(0.04+v*v*0.38+0.18*v)*UP
      f.rod(last,at,0.009,0.007,5)
      last=at
    }
  }
  f.loopTube(vec3(0.0,0.035,0.0),vec3(1.0,0.0,0.0),vec3(0.0,0.0,1.0),0.013,0.0005)
}
mesh Loop{
  f.loopTube(vec3(0.0),vec3(1.0,0.0,0.0),vec3(0.0,0.0,1.0),0.0016,0.00012)
}
mesh Arc{
  f.arcTube(vec3(0.0),vec3(1.0,0.0,0.0),vec3(0.0,1.0,0.0),0.02,3.12,0.0028,0.00029)
}
mesh Gem{f.rod(-UP,vec3(0.0),0.05,1.0,8);f.rod(vec3(0.0),UP,1.0,0.05,8)}
part Plinth(h:f32,r:f32,depth:f32,c:vec3){
  place Cylinder with Porcelain at transform(UP*h,NO_ROTATION,vec3(r,depth,r)) tint vec4(c,1.0)
}
part Hall(){
  for i in 0..3{
    let j=f32(i)
    let r=1.235-j*0.138
    let y=j*0.115
    mount Plinth(y+0.05,r,0.05,IVORY)
    mount Plinth(y+0.096,r+0.014,0.012,GOLD)
    for k in 0..52{
      let t=f32(k)*TAU/52.0
      let pos=vec3(cos(t)*(r-0.04),y+0.16,sin(t)*(r-0.04))
      place s.Pipe with Porcelain at transform(pos,NO_ROTATION,vec3(0.012,0.061,0.012)) tint vec4(IVORY,1.0)
    }
    place Loop with Porcelain at transform(UP*(y+0.19),NO_ROTATION,vec3(r-0.04,5.0,r-0.04)) tint vec4(IVORY,1.0)
  }
  for i in 0..3{
    let j=f32(i)
    let y=0.336+j*0.52
    let r=0.935-j*0.15
    let col=if i==0{PLUM}else{JADE}
    mount Plinth(y+0.22,0.71*r,0.22,col)
    for k in 0..28{
      let t=f32(k)*TAU/28.0
      let at=vec3(cos(t)*r*0.73,y+0.215,sin(t)*r*0.73)
      place s.Pipe with Alloy at transform(at,NO_ROTATION,vec3(0.023,0.224,0.023)) tint vec4(COPPER,1.0)
      place s.Pipe with s.Lamp at transform(at+UP*0.105,NO_ROTATION,vec3(0.026,0.04,0.026)) tint vec4(GOLD*2.4,1.0)
    }
    mount Plinth(y+0.39,0.838*r,0.055,GOLD)
    let pose=transform(UP*(y+0.433),NO_ROTATION,vec3(r,if i==2{0.82}else{0.59},r))
    place Roof with Alloy at pose tint vec4(#0b4267,1.0)
    place Tiles with Alloy at pose tint vec4(#c9d4ca,1.0)
  }
  mount Plinth(2.318,0.148,0.04,GOLD)
  place Gem with Alloy at transform(UP*2.447,NO_ROTATION,vec3(0.096,0.148,0.096)) tint vec4(GOLD,1.0)
  place Jewel with s.Lamp at transform(UP*2.526,NO_ROTATION,vec3(0.034,0.22,0.034)) tint vec4(GOLD*2.2,1.0)
}
part Highrise(x:vec3,h:vec3,c:vec3){
  place s.Block with Office at transform(x+h.y*UP,NO_ROTATION,h) tint vec4(c,1.0)
  place s.Block with Alloy at transform(x+2.0*h.y*UP,NO_ROTATION,vec3(h.x,0.008,h.z)) tint vec4(#5493ae,1.0)
}
part Monument(){
  place Zun with Office tint vec4(#449db6,1.0)
  place Ribs with Alloy tint vec4(#c8eeff,1.0)
  place Crown with s.Lamp tint vec4(GOLD*1.75,1.0)
}
part Arch(){
  let base=vec3(0.32,1.32,0.0)
  let h=vec3(0.302,1.36,0.36)
  place s.Block with Office at transform(-base.x*vec3(1.0,0.0,0.0)+vec3(-0.13,1.33,-0.2),rotateZ(-0.173),h) tint vec4(JADE,1.0)
  place s.Block with Office at transform(vec3(0.586,1.16,0.29),rotateZ(0.22),h*0.89) tint vec4(#4a97b8,1.0)
  place s.Block with Office at transform(vec3(0.013,2.433,0.042),yaw(-0.66)*rotateZ(-0.235),vec3(0.67,0.26,0.339)) tint vec4(INK,1.0)
  place s.Block with Alloy at transform(vec3(0.013,2.7,0.042),yaw(-0.66)*rotateZ(-0.235),vec3(0.65,0.018,0.339)) tint vec4(ICE,1.0)
}
pub part Capital(){
  place Cylinder with Plaza at transform(-0.11*UP,NO_ROTATION,vec3(6.65,0.11,6.65))
  for i in 0..6{
    let r=3.83+0.41*f32(i)
    place Loop with Fibre at transform(UP*0.034,NO_ROTATION,vec3(r)) tint vec4(if i%3==1{GOLD}else{ICE},f32(i)*0.427)
  }
  for i in 0..120{
    let t=f32(i)*TAU/120.0
    let pos=vec3(cos(t)*5.7,0.067,sin(t)*5.7)
    let l=if i%10==0{0.18}else{0.038}
    place s.Block with s.Lamp at transform(pos,yaw(-t),vec3(l,0.004,0.006)) tint vec4(if i%10==0{GOLD}else{ICE*0.55},1.0)
  }
  for i in 0..13{
    for j in 0..11{
      let x=(f32(i)-6.0)*0.681
      let z=(f32(j)-6.0)*0.68
      let r=length(vec2(x,z))
      if r<4.57 && (z<0.45 || abs(x)>1.68) && (abs(x-0.68)>0.7 || abs(z+1.36)>0.7) && (abs(x+1.8)>1.05 || abs(z+0.54)>0.94){
        let rand=n.hash2(i,j)
        let height=(0.14+rand*rand*1.54)*(1.19-r/6.0)*if z>0.5{0.44}else{1.0}
        let h=vec3(0.149+0.11*n.hash2(i+3,j),height,0.14+0.079*n.hash2(i,j+3))
        let pt=vec3(x,0.0,z)
        mount Highrise(pt,h,mix(INK,JADE,n.hash2(i+9,j)))
        if i%3==0{
          mount Highrise(pt+UP*(2.0*h.y),vec3(h.x*0.8,0.065,h.z*0.8),INK)
        }
      }
    }
  }
  mount Monument() at translate(vec3(0.65,0.0,-1.41))
  mount Arch() at translate(vec3(-1.86,0.0,-0.47))
  mount Hall() at transform(vec3(0.1,0.0,2.13),NO_ROTATION,vec3(1.07))
  for k in 0..9{
    let a=0.81*f32(k)
    let col=if k%3==1{GOLD}else{ICE*0.8}
    place Arc with Fibre at transform(vec3(cos(a)*0.8,0.055,sin(a)),yaw(a),vec3(4.1+0.6*n.hash(k),2.1+1.42*n.hash(k+9),2.8)) tint vec4(col,0.71*f32(k))
  }
}
pub fn trains(t:f32,density:i32){
  pulse=t
  for i in 0..density{
    let a=0.81*f32(i%9)
    let j=i%9
    let b=3.14*fract(t*(0.071+0.033*n.hash(i+95))+n.hash(i))
    let h=2.1+1.42*n.hash(j+9)
    let r=4.1+0.6*n.hash(j)
    let at=vec3(cos(a)*0.8,0.055,sin(a))+yaw(a)*vec3(r*cos(b),h*sin(b),0.0)
    let size=0.013+0.018*n.hash(i*131)
    draw Gem with s.Lamp at transform(at,NO_ROTATION,vec3(size)) tint vec4(if j%3==1{GOLD*4.2}else{ICE*3.8},1.0)
  }
}
