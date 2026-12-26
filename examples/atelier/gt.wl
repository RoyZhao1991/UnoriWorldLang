// SABLE GT. Metres, Y up, nose towards -Z. The same solids, glazing and
// wheel instances serve the inspection rig and the three street vehicles.
use form from "std/form"
use optic from "std/optics"
use p from "std/profile"
const WHEELBASE:f32=2.73
const R:f32=0.356
const ARC:f32=R+0.034
const AXLE:f32=WHEELBASE*0.5
const TRACK:f32=0.878
const END:f32=2.26
const BASE:f32=0.145

// Stations along Z. [half beam, shoulder, deck centre].
spline hull {
  -2.26:[0.847,0.553,0.492], -2.18:[0.926,0.602,0.537]
  -1.94:[0.983,0.683,0.614], -1.62:[1.013,0.776,0.667]
  -1.33:[1.021,0.81,0.697], -0.98:[0.989,0.784,0.727]
  -0.52:[0.954,0.757,0.765], 0.14:[0.947,0.755,0.781]
  0.71:[0.976,0.808,0.789], 1.15:[1.018,0.887,0.825]
  1.48:[1.038,0.911,0.855], 1.81:[1.019,0.864,0.831]
  2.12:[0.977,0.848,0.824], 2.26:[0.897,0.856,0.836]
}
// Signed inset at the belt line and the undercut below it.
spline sculpt { 0:-0.077, 0.07:-0.041, 0.19:-0.04, 0.43:-0.021, 0.64:-0.006, 0.84:0, 0.95:-0.006, 1:-0.029 }
pub fn contactAt(local:vec2,spread:f32)->f32 {
  let q=abs(local)
  let chassis=1.0-smoothstep(0.255,1.05,length(max(q-vec2(0.59,1.62),vec2(0.0))))
  let feet=1.0-smoothstep(0.073,0.344,length((q-vec2(TRACK+spread*0.73,AXLE))*vec2(0.77,1.0)))
  return 1.0-max(0.92*chassis,0.998*feet)
}
pub fn contact(local:vec2)->f32 {return contactAt(local,0.0)}
fn gap(z:f32)->f32 { return abs(z)-AXLE }
fn cut(z:f32)->f32 { return form.round_cut(gap(z),R,ARC,BASE) }
fn sideX(z:f32,y:f32)->f32 {
  let h=hull(z)
  let t=saturate((y-BASE)/(h.y-BASE))
  let d=length(vec2(gap(z),max(0.0,y-R)))
  let waist=(1.0-smoothstep(0.43,0.965,abs(z)))*smoothstep(0.04,0.54,t)*(1.0-smoothstep(0.54,0.92,t))
  return h.x+sculpt(t)-0.029*waist+0.009*(1.0-smoothstep(ARC,ARC+0.112,d))
}
// Ease the foremost and rearmost stations into the bumper skin.
fn skin(x:f32,y:f32,z:f32)->vec3 {
  let a=abs(x)
  let b=saturate((abs(z)-1.83)/0.43)
  let corner=0.125*a*a*a*a+0.11*max(0.0,0.36-y)
  return vec3(x,y,z-sign(z)*corner*b*b)
}
fn flank(s:f32,z:f32,y:f32)->vec3 { return skin(s*sideX(z,y),y,z) }
fn deck(s:f32,z:f32,u:f32)->vec3 {
  let h=hull(z)
  let a=u*u
  let bump=smoothstep(0.46,0.847,u)*(1.0-smoothstep(0.847,1.0,u))
  let v=mix(h.z,h.y,0.28*a+0.72*a*a)+bump*(0.018+0.018*smoothstep(0.0,0.105,h.y-h.z))
  return skin(s*sideX(z,h.y)*u,v,z)
}
// Parametrize the notch by angle. The two end stations at each opening
// have the same Z but different lower endpoints, giving a square return.
fn station(k:i32)->vec2 {
  let rear=k>80
  let i=if rear { 160-k } else { k }
  var z=-END+f32(i)*(END-AXLE-ARC)/20.0
  var y=BASE
  if i>=21 && i<=57 {
    let a=f32(i-21)*PI/36.0
    z=-AXLE-ARC*cos(a)
    y=R+ARC*sin(a)
  }
  if i==20 { z=-AXLE-ARC-0.012 }
  if i>=58 { z=(-AXLE+ARC)*f32(80-i)/22.0 }
  if i==58 { z=-AXLE+ARC+0.012 }
  return vec2(if rear {-z} else {z}, y)
}
fn sideRow(s:f32,z:f32,bottom:f32)->i32 {
  let h=hull(z)
  var first=0
  for j in 0..14 {
    let y=mix(bottom,h.y,1.0-pow(1.0-f32(j)/13.0,1.7))
    let dz=flank(s,z+0.001,y)-flank(s,z-0.001,y)
    let dy=flank(s,z,y+0.001)-flank(s,z,y-0.001)
    let tangent=if j==13 { deck(s,z,0.992)-flank(s,z,y-0.004) } else { dy }
    let k=vert_full(flank(s,z,y),normalize(cross(tangent,dz))*s,vec2(z,y))
    if j==0 { first=k }
  }
  for i in 1..17 {
    let u=1.0-f32(i)/16.0
    let dz=deck(s,z+0.001,u)-deck(s,z-0.001,u)
    let dx=deck(s,z,u+0.001)-deck(s,z,u-0.001)
    vert_full(deck(s,z,u),normalize(cross(dz,dx))*s,vec2(z,u))
  }
  return first
}
fn face(end:f32,x:f32,y:f32)->vec3 {
  let edge=sideX(end*END,y)
  let round=1.0-min(1.0,abs(x)/edge)
  let lip=if end<0.0 {0.038} else {0.02}
  return skin(x,y,end*END)+vec3(0.0,0.0,end*lip*round*round*(1.0-smoothstep(0.40,0.49,y)))
}
fn bulkhead(s:f32,end:f32) {
  var prev=0
  for j in 0..17 {
    let t=f32(j)/16.0
    let top=deck(s,end*END,t)
    var first=0
    for k in 0..14 {
      let y=mix(BASE,top.y,1.0-pow(1.0-f32(k)/13.0,1.7))
      let x=s*mix(sideX(end*END,y),abs(top.x)/max(0.00001,t),smoothstep(0.86,1.0,f32(k)/13.0))*t
      let ix=vert(face(end,x,y))
      if k==0 { first=ix }
    }
    if j>0 { form.bridge(prev,first,14,false,s*end>0.0) }
    prev=first
  }
}
// Both the inner tub and the opening share the same edge stations.
const SILL0:i32=61
const SILL1:i32=100
const RAIL:i32=4
mesh Coachwork {
  seal()
  crease(52deg)
  for m in 0..2 {
    let s=f32(2*m-1)
    var prev=0
    for i in 0..161 {
      let zy=station(i)
      let h=hull(zy.x)
      require(zy.y<h.y-0.024,"wheel opening intersects shoulder")
      require(length(vec2(gap(zy.x),max(0.0,zy.y-R)))>=R+0.03,"insufficient wheel clearance")
      let start=sideRow(s,zy.x,zy.y)
      if i>0 {
        let count=if i>SILL0 && i<=SILL1 {14+RAIL} else {30}
        form.bridge(prev,start,count,false,s<0.0)
      }
      prev=start
    }
    rearSheet(s)
    bulkhead(s,-1.0)
  }
}
// Rolled inner edges of the wheel openings. Black liners curve around the
// tyre and terminate behind it, leaving real air between rubber and metal.
fn arcPoint(s:f32,end:f32,i:i32,r:f32)->vec3 {
  let a=clamp(f32(i),0.0,36.0)*PI/36.0
  let z=end*AXLE-r*cos(a)
  let y=if i<0 || i>36 {BASE} else {R+r*sin(a)}
  return flank(s,z,y)
}
mesh Returns {
  seal()
  crease(30deg)
  for m in 0..4 {
    let s=f32(m%2*2-1)
    let end=f32(m/2*2-1)
    let back=vert(vec3(0.521*s,BASE,end*AXLE))
    var prev=0
    for i in -1..38 {
      let q=arcPoint(s,end,i,ARC)
      let k=vert(vec3(0.521*s,q.y,q.z))
      vert(q)
      vert(q+vec3(s*0.004,0.0,0.0))
      vert(arcPoint(s,end,i,ARC+0.012)+vec3(s*0.002,0.0,0.0))
      if i>=0 {
        form.bridge(prev,k,4,false,s<0.0)
        if s>0.0 { tri(back,prev,k) } else { tri(back,k,prev) }
      }
      prev=k
    }
  }
}
material Ink { surface(f){ return Surface{normal:f.normal,albedo:#11151c,rough:0.364,metal:0.31} } }
material Trim { surface(f){ return Surface{normal:f.normal,albedo:optic.conductor(vec3(3.3,3.1,2.9),vec3(3.36,3.32,3.25)),rough:0.237,metal:1.0} } }
material Paint {
  surface(f){
    let edge=1.0-saturate(dot(f.normal,f.view))
    let path=optic.path(0.062,1.0-edge,1.52)
    let lacquer=optic.transmission(vec3(0.35,2.9,1.67),2.0*path)
    let base=f.tint.xyz*(0.84+0.24*edge)*lacquer
    return Surface{normal:f.normal,albedo:base,metal:0.39,rough:0.292,clearcoat:1.0,coat_rough:0.104}
  }
}
// Revolve a profile around local +Z. Circumferential features are instanced
// with the wheel, including the drilled rotor, barrel, spoke webs and lip.
const profile:[vec2;12]=[vec2(-0.112,0.256),vec2(-0.133,0.29),vec2(-0.125,0.336),vec2(-0.105,0.35),vec2(-0.082,0.355),vec2(0.0,R),vec2(0.082,0.355),vec2(0.105,0.349),vec2(0.123,0.337),vec2(0.131,0.319),vec2(0.134,0.29),vec2(0.123,0.257)]
mesh Tyre {
  crease(49deg)
  let steps=form.circleSteps(R,0.00017)
  var prev=0
  for i in 0..len(profile) {
    let q=profile[i]
    require(q.y<=R && q.y<ARC,"tyre sinks through the road or strikes opening")
    require(TRACK+q.x<1.018,"tyre projects past fender")
    let k=form.ring(q.x,q.y,steps)
    if i>0 { form.bridge(prev,k,steps,true,false) } else { form.cap(k,steps,true) }
    prev=k
  }
  require(abs(profile[5].y-R)<0.00001,"tyre does not touch the ground")
  form.bridge(prev,form.ring(-0.109,0.25,steps),steps,true,false)
}
fn spoke(theta:f32,hand:f32) {
  // Three tapered sections of a forged split spoke.
  var prev=0
  for i in 0..3 {
    let t=f32(i)*0.5
    let rad=0.045+t*0.2
    let a=theta-0.13*t+hand*(0.03+0.137*t*t)
    let z=0.094+0.034*t+0.008*sin(t*PI)
    let turn=axis_angle(vec3(0.0,0.0,1.0),-a)
    let origin=vec3(p.point(a/TAU)*rad,z)
    let rot=turn*axis_angle(vec3(1.0,0.0,0.0),-90deg)
    let k=form.section(transform(origin,rot,vec3(1.0)),vec2(0.016-0.007*t,0.017-0.008*t),0.0031,1)
    if i>0 { form.bridge(prev,k,8,true,false) } else { form.cap(k,8,true) }
    if i==2 { form.cap(k,8,false) }
    prev=k
  }
}
mesh Forging {
  crease(38deg)
  let steps=form.circleSteps(0.266,0.00017)
  form.band(0.132,0.266,0.012,0.007,steps)
  form.band(0.125,0.253,0.032,0.007,steps)
  form.band(0.122,0.07,0.05,0.014,36)
  for i in 0..7 {
    let a=f32(i)*TAU/7.0
    spoke(a,1.0)
    spoke(a,-1.0)
  }
  for i in 0..5 {
    let q=p.point(f32(i)*0.2)*0.043
    form.rod(vec3(q,0.114),vec3(q,0.125),0.008,0.007,6)
  }
}
mesh Barrel {
  form.band(0.127,0.262,0.199,0.012,form.circleSteps(0.262,0.00017))
  form.rod(vec3(0.0,0.0,-0.072),vec3(0.0,0.0,0.114),0.074,0.05,32)
  form.rod(vec3(0.0,0.0,0.110),vec3(0.0,0.0,0.123),0.025,0.022,20)
}
mesh Rotor { form.band(0.032,0.209,0.022,0.141,56) }
mesh Caliper { form.bezel(translate(vec3(-0.17,0.03,0.027)),vec3(0.041,0.086,0.038),0.022,0.012,3) }
material Rubber {
  surface(f) {
    let q=f.local
    let r=length(q.xy)
    let a=atan2(q.y,q.x)
    let tread=abs(fract(q.z*19.0)-0.5)
    let ribs=smoothstep(0.42,0.48,tread)
    let lug=smoothstep(0.35,0.48,abs(fract(a*14.0+abs(q.z)*4.0)-0.5))
    let relief=(1.0-smoothstep(3.3,6.0,f.dist))*max(ribs,lug)*smoothstep(0.319,0.34,r)
    let embossed=1.0-smoothstep(0.0,0.0017,abs(r-0.316))
    let c=#20232a*(1.0-0.72*relief+embossed*0.46)
    return Surface{albedo:c,normal:f.normal,rough:0.66+relief*0.25,ao:0.62+0.29*smoothstep(0.0,0.3,f.world.y)}
  }
}
material Disc {
  surface(f) {
    let r=length(f.local.xy)
    let a=atan2(f.local.y,f.local.x)
    let holes=length(vec2(fract(a*5.0+r*7.0),fract(r*46.0))-vec2(0.5))
    let t=smoothstep(0.12,0.218,holes)*(0.8+0.15*sin(r*1189.0))
    return Surface{albedo:#767b80*t,normal:f.normal,rough:0.49,metal:0.69,ao:0.7}
  }
}
material Red { surface(f){return Surface{normal:f.normal,albedo:#ff360a,rough:0.32,metal:0.29}} }
// Greenhouse. Every seam, window bead and pillar refers to a shared pair
// of boundaries. The arched windshield meets the roof at the same stations.
spline cabin {
  -1.19:[0.777,0.687,0.714], -1.05:[0.819,0.702,0.792],
  -0.77:[0.868,0.668,0.965], -0.39:[0.878,0.630,1.147],
  -0.19:[0.883,0.611,1.214], 0.06:[0.887,0.606,1.255]
  0.4:[0.888,0.617,1.263], 0.66:[0.887,0.639,1.232]
  1.0:[0.87,0.638,1.14], 1.27:[0.836,0.635,1.036]
  1.71:[0.74,0.632,0.894], 1.92:[0.65,0.608,0.822]
}
fn foot(s:f32,z:f32)->vec3 {
  let w=cabin(z).x
  return deck(s,z,w/sideX(z,hull(z).y))
}
fn crown(s:f32,z:f32,u:f32)->vec3 {
  let c=cabin(z)
  let y=c.z-0.042*u*u-0.011*u*u*u*u
  return vec3(c.y*s*u,y,z)
}
fn window(s:f32,z:f32,t:f32)->vec3 {
  let a=foot(s,z)
  let b=crown(s,z,1.0)
  return mix(a,b,t)+vec3(s*0.052,0.028,0.0)*(t*(1.0-t)*4.0)
}
fn glassPanel(lo:f32,hi:f32,steps:i32) {
  var prev=0
  for i in 0..steps+1 {
    let z=mix(lo,hi,f32(i)/f32(steps))
    var first=0
    for j in 0..41 {
      let u=1.0-f32(j)/20.0
      let k=vert(crown(1.0,z,u))
      if j==0 { first=k }
    }
    if i>0 { form.bridge(prev,first,41,false,false) }
    prev=first
  }
}
fn panel(s:f32,lo:f32,hi:f32,steps:i32,low:f32,high:f32) {
  var prev=0
  for i in 0..steps+1 {
    let z=mix(lo,hi,f32(i)/f32(steps))
    var first=0
    for j in 0..11 {
      let t=mix(low,high,f32(j)/10.0)
      let k=vert(window(s,z,t))
      if j==0 { first=k }
    }
    if i>0 { form.bridge(prev,first,11,false,s<0.0) }
    prev=first
  }
}
mesh Screen {
  seal()
  glassPanel(-1.19,-0.192,21)
  glassPanel(0.672,1.92,20)
  for i in 0..2 {
    let s=f32(2*i-1)
    panel(s,-0.99,0.61,32,0.057,0.838)
    panel(s,0.66,1.04,9,0.057,0.838)
  }
}
mesh Roof {
  seal()
  glassPanel(-0.192,0.672,19)
  for i in 0..2 {
    let s=f32(2*i-1)
    panel(s,-1.19,-0.99,6,0.0,1.0)
    panel(s,-0.99,0.61,32,0.838,1.0)
    panel(s,0.61,0.66,1,0.838,1.0)
    panel(s,0.66,1.04,9,0.838,1.0)
    panel(s,1.04,1.92,22,0.0,1.0)
  }
}
mesh Surround {
  seal()
  for i in 0..2 {
    let s=f32(2*i-1)
    panel(s,-0.99,0.61,32,0.0,0.057)
    panel(s,0.61,0.66,1,0.0,0.838)
    panel(s,0.66,1.04,9,0.0,0.057)
    var last=-1
    for j in 0..29 {
      let z=mix(0.67,1.81,f32(j)/28.0)
      let k=form.loopAt(crown(s,z,1.0),crown(s,z+0.01,1.0)-crown(s,z-0.01,1.0),vec3(s,0.0,0.0),0.009,5)
      if last>=0 { form.bridge(last,k,5,true,false) }
      last=k
    }
  }
}
material Glass blend {
  surface(f) {
    let edge=1.0-saturate(dot(f.normal,f.view))
    let pass=optic.transmission(vec3(181.0,123.0,104.0),optic.path(0.004,1.0-edge,1.52))
    let opacity=1.0-dot(pass,vec3(0.213,0.715,0.072))*(1.0-0.34*edge)
    return Surface{albedo:#112738*pass,ior:1.52,rough:0.121,normal:f.normal,opacity:opacity,clearcoat:0.15}
  }
}
mesh Cockpit {
  crease(46deg)
  for i in 0..2 {
    let s=f32(2*i-1)
    let tilt=axis_angle(vec3(1.0,0.0,0.0),13deg)
    form.bezel(translate(vec3(s*0.391,0.503,0.242)),vec3(0.223,0.084,0.247),0.068,0.027,4)
    for k in 0..2 {
      let edge=f32(2*k-1)
      form.bezel(transform(vec3(s*0.391+0.176*edge,0.722,0.408),tilt,vec3(1.0)),vec3(0.046,0.183,0.079),0.043,0.029,3)
    }
    form.bezel(transform(vec3(s*0.391,0.722,0.454),tilt,vec3(1.0)),vec3(0.228,0.205,0.063),0.084,0.032,4)
    form.bezel(transform(vec3(s*0.391,1.007,0.521),tilt,vec3(1.0)),vec3(0.135,0.101,0.051),0.061,0.026,4)
  }
  // A recessed dash, a real steering ring and three spokes.
  form.bezel(translate(vec3(0.0,0.753,-0.537)),vec3(0.688,0.07,0.162),0.061,0.024,3)
  let pivot=vec3(-0.39,0.83,-0.26)
  let tilt=axis_angle(vec3(1.0,0.0,0.0),-16deg)
  var prev=0
  for i in 0..28 {
    let a=TAU*f32(i)/27.0
    let q=pivot+tilt*vec3(p.point(a/TAU)*0.149,0.0)
    let r=tilt*axis_angle(vec3(0.0,0.0,1.0),-a)*yaw(90deg)
    let k=form.ellipse(transform(q,r,vec3(1.0)),vec2(0.014),7)
    if i>0 { form.bridge(prev,k,7,true,false) }
    if i%9==0 && i<27 { form.rod(pivot,q,0.021,0.013,6) }
    prev=k
  }
  form.rod(pivot-vec3(0.0,0.0,0.13),pivot+vec3(0.0,0.0,0.027),0.026,0.051,16)
}
mesh Lining {
  // Recessed cabin, rear parcel shelf and cross rails.
  let rim=1.0-f32(RAIL)/16.0
  for i in 0..2 {
    let s=f32(2*i-1)
    var shelf=-1
    var prev=-1
    for k in 58..116 {
      let z=station(k).x
      let q=deck(s,z,rim)
      let w=cabin(z).x-0.031
      let a=vert(deck(s,z,w/sideX(z,hull(z).y))+vec3(0.0,0.009,0.0))
      vert(q+vec3(0.0,0.009,0.0))
      vert(vec3(q.x*0.93,0.323,z))
      vert(vec3(0.0,0.323,z))
      if k>58 { form.bridge(prev,a,4,false,s<0.0) }
      prev=a
      if k<=SILL0 || k>=SILL1 {
        var start=0
        for j in 0..13 {
          let v=deck(s,z,rim*(1.0-f32(j)/12.0))+vec3(0.0,0.009,0.0)
          let x=vert(v)
          if j==0 {start=x}
        }
        if (k>58 && k<=SILL0) || k>SILL1 { form.bridge(shelf,start,13,false,s<0.0) }
        shelf=start
        if k==SILL0 || k==SILL1 {
          for j in 0..12 {
            let x=vert(vec3(q.x*0.93*(1.0-f32(j)/12.0),0.323,z))
            vert(vec3(q.x*0.93*(1.0-f32(j+1)/12.0),0.323,z))
            form.bridge(x,start+j,2,false,(s<0.0)!=(k==SILL1))
          }
        }
      }
    }
  }
}
material Hide {surface(f){return Surface{normal:f.normal,albedo:#221f21,rough:0.78,ao:0.54}}}

// Door cutout in side elevation, referenced to the actual skin.
spline door {
  0:[-0.82,0.736], 1:[-0.842,0.624], 2:[-0.817,0.46], 3:[-0.742,0.30]
  4:[-0.62,0.247], 5:[-0.31,0.24], 6:[0.12,0.24], 7:[0.37,0.256]
  8:[0.465,0.342], 9:[0.55,0.555], 10:[0.652,0.773]
}
fn doorPoint(s:f32,t:f32)->vec3 {
  let q=door(t)
  return flank(s,q.x,q.y)+vec3(0.001*s,0.0,0.0)
}
fn intake(s:f32,t:f32,u:f32)->vec3 {
  let k=t*t
  let z=mix(0.08,0.916,t)
  let low=0.247+0.08*k
  let top=low+0.33*k+0.028*t
  let h=mix(low,top,u)
  let x=0.005+0.021*sin(PI*u)*t
  return flank(s,z,h)+vec3(s*x,0.0,0.0)
}
mesh Shutlines {
  seal()
  for m in 0..2 {
    let s=f32(2*m-1)
    var last=-1
    for i in 0..61 {
      let t=f32(i)/6.0
      let x=doorPoint(s,t)
      let tan=doorPoint(s,t+0.02)-doorPoint(s,t-0.02)
      let k=form.loopAt(x,tan,vec3(s,0.0,0.0),0.0035,5)
      if last>=0 { form.bridge(last,k,5,true,false) }
      last=k
    }
    // Flush power handle and recess.
    let handle=flank(s,0.385,0.663)
    form.bezel(transform(handle+vec3(0.003*s,0.0,0.0),yaw(s*85deg),vec3(1.0)),vec3(0.095,0.017,0.007),0.013,0.002,3)
    last=-1
    for i in 0..43 {
      let z=mix(-2.248,-1.064,f32(i)/42.0)
      let u=0.416+0.157*smoothstep(-2.29,-0.96,z)
      last=form.ribbon(last,deck(s,z,u)+vec3(0.0,0.0028,0.0),deck(s,z,u+0.006)+vec3(0.0,0.0028,0.0),s>0.0)
    }
    last=-1
    for i in 0..21 {
      let t=f32(i)/20.0
      var first=0
      for j in 0..9 {
        let k=vert(intake(s,t,f32(j)/8.0))
        if j==0 { first=k }
      }
      if last>=0 { form.bridge(last,first,9,false,s<0.0) }
      last=first
    }
    let post=window(s,-0.744,0.131)
    form.rod(post-vec3(0.032*s,0.0,0.0),vec3(s*1.032,0.911,-0.67),0.028,0.021,12)
    // Side sills sweep up into the intakes.
    last=-1
    for j in 0..33 {
      let z=-0.962+f32(j)*1.924/32.0
      let v=smoothstep(0.06,0.96,z)
      let h=0.194+0.096*v*v
      let k=vert(vec3(0.781*s,0.095,z))
      vert(vec3((0.977+v*0.023)*s,0.104,z))
      vert(vec3((0.98+v*0.026)*s,0.132+0.028*v,z))
      vert(flank(s,z,h)+vec3(0.005*s,0.0,0.0))
      vert(vec3(s*0.81,h,z))
      if last>=0 {form.bridge(last,k,5,true,s<0.0)} else { form.cap(k,5,s>0.0) }
      if j==32 { form.cap(k,5,s<0.0) }
      last=k
    }
  }
}
mesh Detail {
  crease(49deg)
  seal()
  for m in 0..2 {
    let s=f32(2*m-1)
    let handle=flank(s,0.385,0.663)
    form.bezel(transform(handle+vec3(0.011*s,0.002,0.0),yaw(s*85deg),vec3(1.0)),vec3(0.081,0.008,0.006),0.006,0.0015,2)
    var last=-1
    for j in 0..28 {
      let t=f32(j)/27.0
      let z=-0.94+1.844*t
      let v=smoothstep(0.06,0.96,z)
      let a=vec3((0.977+v*0.027)*s,0.132+0.028*v,z)
      last=form.ribbon(last,a,vec3((0.967+v*0.027)*s,0.151+0.079*v*v,z),s<0.0)
    }
    last=-1
    for j in 0..18 {
      let v=f32(j)/17.0
      let q=intake(s,1.0,v)
      let x=0.043*sin(PI*v)+0.012
      let k=vert(q)
      vert(q+vec3(s*x,0.0,0.0))
      vert(q+vec3(s*x*0.9,0.0,0.017))
      vert(q+vec3(-s*0.017,0.0,0.053))
      if last>=0 { form.bridge(last,k,4,false,s>0.0) }
      last=k
    }
    // Tapered wing mirror, rotated about the door mount.
    let base=vec3(s*1.034,0.934,-0.694)
    last=-1
    for i in 0..12 {
      let t=f32(i)/11.0
      let c=base+vec3(s*(t-0.5)*0.235,0.017*t,0.031*t)
      let size=0.097+0.903*sqrt(max(0.0,1.0-(2.0*t-1.0)*(2.0*t-1.0)))
      let k=form.ellipse(transform(c,yaw(s*90deg),vec3(1.0)),size*vec2(0.079,0.045),16)
      if last>=0 { form.bridge(last,k,16,true,false) } else { form.cap(k,16,true) }
      if i==11 { form.cap(k,16,false) }
      last=k
    }
  }
}
mesh Inlay {
  for m in 0..2 {
    let s=f32(m*2-1)
    for i in 0..3 {
      let a=0.62+f32(i)*0.117
      let start=intake(s,a,0.21)
      let end=intake(s,a+0.067,0.86)
      form.rod(start+vec3(s*0.007,0.0,0.0),end+vec3(s*0.009,0.0,0.0),0.008,0.006,6)
    }
    let c=vec3(s*1.034,0.942,-0.616)
    let rot=yaw(-s*0.16)
    let k=form.ellipse(transform(c,rot,vec3(1.0)),vec2(0.093,0.033),24)
    form.cap(k,24,false)
    let base=form.ellipse(transform(c-vec3(0.0,0.0,0.042),rot,vec3(1.0)),vec2(0.094,0.035),24)
    form.bridge(base,k,24,true,false)
  }
}
material Indent { surface(f){return Surface{normal:f.normal,albedo:#05080a,rough:0.61,metal:0.24,ao:0.26}} }

// A swept bezel following a prescribed recess. Width changes with height,
// so a cooling duct can taper without shearing its rounded corners.
fn duct(cx:f32,cy:f32,w:f32,h:f32,lean:f32,taper:f32) {
  var prev=0
  for i in 0..4 {
    let inset=if i==0 {0.0} else {if i==1 {0.006} else {if i==2 {0.016} else {0.032}}}
    let depth=if i==0 {0.002} else {if i==1 {0.049} else {if i==2 {0.055} else {0.017}}}
    var first=0
    for j in 0..24 {
      let xy=p.rounded(f32(j/6)*0.25+f32(j%6)*0.025,vec2(w-inset,h-inset),0.042-inset*0.68)
      let x=xy.x*(1.0+xy.y*taper)+xy.y*lean+cx
      let y=cy+xy.y
      let ix=vert(face(-1.0,x,y)-vec3(0.0,0.0,depth))
      if j==0 { first=ix }
    }
    if i>0 { form.bridge(prev,first,24,true,false) }
    prev=first
  }
  let center=vert(face(-1.0,cx,cy)-vec3(0.0,0.0,0.028))
  for j in 0..24 { tri(center,prev+j,prev+(j+1)%24) }
}
mesh Louvres {
  crease(33deg)
  duct(0.0,0.277,0.455,0.121,0.0,-1.12)
  for m in 0..2 {
    let s=f32(m*2-1)
    duct(s*0.633,0.294,0.137,0.124,s*0.292,0.53)
    for j in 0..3 {
      let a=f32(j-1)
      form.bezel(translate(face(-1.0,s*(0.633+0.015*a),0.294+0.045*a)-vec3(0.0,0.0,0.041)),vec3(0.111,0.008,0.016),0.006,0.003,2)
    }
  }
  for j in -6..7 {
    let x=f32(j)*0.058
    form.bezel(translate(face(-1.0,x,0.277)-vec3(0.0,0.0,0.035)),vec3(0.004,0.087,0.014),0.0035,0.0019,1)
  }
}
fn running(s:f32,u:f32,h:f32,delta:f32)->vec3 {
  let x=0.428+u*0.36
  let y=0.471+0.042*u*u+0.009*u
  let k=1.0-0.39*u
  return face(-1.0,x*s,y+h*k)-vec3(0.0,0.0,delta)
}
fn signature(s:f32,lo:f32,hi:f32,b:f32,t:f32,depth:f32) {
  var last=-1
  for i in 0..17 {
    let u=mix(lo,hi,f32(i)/16.0)
    last=form.ribbon(last,running(s,u,b,depth),running(s,u,t,depth),s<0.0)
  }
}
fn visor(s:f32,t:f32,u:f32)->vec3 {
  let z=-END+t*0.486
  let x=mix(0.532+0.36*t,0.976-0.025*t,u)
  return deck(s,z,x)
}
mesh Headlamps {
  seal()
  for m in 0..2 {
    let s=f32(m*2-1)
    signature(s,0.0,1.0,-0.052,0.026,0.01)
    var prev=-1
    for i in 0..25 {
      let t=f32(i)/24.0
      var first=0
      for j in 0..9 {
        let u=f32(j)/8.0
        let k=vert(visor(s,t,u)+vec3(0.0,0.005,0.0))
        if j==0 { first=k }
      }
      if prev>=0 { form.bridge(prev,first,9,false,s>0.0) }
      prev=first
    }
    prev=-1
    for i in 0..17 {
      let u=f32(i)/16.0
      prev=form.ribbon(prev,running(s,u,0.026,0.01),visor(s,0.0,u)+vec3(0.0,0.005,0.0),s<0.0)
    }
  }
}
mesh Beam {
  seal()
  for m in 0..2 {
    let s=f32(m*2-1)
    signature(s,0.023,0.98,0.002,0.016,0.013)
    for i in 0..4 {
      let k=f32(i)*0.176
      signature(s,0.193+k,0.317+k,-0.035,-0.016,0.013)
    }
    var last=-1
    for j in 0..18 {
      let t=f32(j)*0.054
      last=form.ribbon(last,visor(s,t,0.86)+vec3(0.0,0.009,0.0),visor(s,t,0.925)+vec3(0.0,0.009,0.0),s>0.0)
    }
    for j in 0..3 {
      let a=0.148+f32(j)*0.161
      let lift=vec3(0.0,0.009,0.0)
      var k=-1
      for l in 0..8 {
        let u=0.75-f32(l)*0.079
        let t=a+u*0.105
        k=form.ribbon(k,visor(s,t,u)+lift,visor(s,t+0.044,u)+lift,s>0.0)
      }
    }
  }
}
// Belly tray, front splitter, rear diffuser and wraparound rear lens.
mesh Aero {
  crease(26deg)
  form.bezel(translate(vec3(0.0,0.128,0.0)),vec3(0.659,0.04,2.186),0.033,0.012,2)
  for m in 0..2 {
    let s=f32(m*2-1)
    var prev=0
    for i in 0..33 {
      let u=f32(i)/32.0
      let x=s*0.949*u
      let z=-2.363+0.133*u*u+0.347*pow(u,11.0)
      let y=0.094+0.017*u+0.067*pow(u,11.0)
      let k=vert(vec3(x,y,-1.811))
      vert(vec3(x,y,z+0.005))
      vert(vec3(x,y+0.018,z))
      vert(vec3(x,0.159,z+0.052))
      vert(vec3(x,0.15,-1.811))
      if i>0 { form.bridge(prev,k,5,false,s<0.0) }
      prev=k
    }
  }
}
// Rear bezel, rolled exhaust outlets and inset number plate.
fn tip(s:f32,j:i32)->vec3 {
  return vec3(s*(0.561+0.132*f32(j)),0.223,2.338-f32(j)*0.012)
}
mesh Pipes {
  crease(58deg)
  for i in 0..2 {
    let s=f32(2*i-1)
    for j in 0..2 {
      let c=tip(s,j)
      var prev=-1
      for k in 0..6 {
        let d=f32(k)*0.2*PI
        let a=form.ellipse(translate(c+vec3(0.0,0.0,0.003*sin(d))),vec2(0.056+0.003*cos(d)),40)
        if k>0 {form.bridge(prev,a,40,true,false)}
        prev=a
      }
    }
  }
  form.bezel(translate(vec3(0.0,0.536,2.255)),vec3(0.239,0.057,0.013),0.012,0.004,3)
  for i in 0..2 {
    let s=f32(i*2-1)
    let p=vec3(s*0.217,0.536,2.27)
    form.rod(p,p+vec3(0.0,0.0,0.005),0.005,0.0035,8)
  }
}
mesh Diffuser {
  crease(46deg)
  for i in 0..2 {
    let s=f32(2*i-1)
    var prev=-1
    for k in 0..25 {
      let u=f32(k)/24.0
      let x=u*0.808
      let z=2.289-0.103*u*u*u*u
      let y=0.321-0.068*pow(u,8.0)
      let h=vert(vec3(s*x,y-0.036,2.09))
      vert(vec3(s*x,y,z-0.023))
      vert(vec3(s*x,y-0.004,z))
      vert(vec3(s*x,y-0.018,z+0.01))
      vert(vec3(s*x,y-0.034,z+0.004))
      vert(vec3(s*x,y-0.024,z-0.017))
      if k>0 {form.bridge(prev,h,6,false,s<0.0)}
      prev=h
    }
    for j in 0..3 {
      let x=s*(0.072+0.157*f32(j))
      let turn=axis_angle(vec3(1.0,0.0,0.0),-0.17)
      form.bezel(transform(vec3(x,0.185,2.21),turn,vec3(1.0)),vec3(0.006,0.091,0.141),0.005,0.003,2)
    }
    for j in 0..2 {
      let c=tip(s,j)
      let a=form.ellipse(translate(c-vec3(0.0,0.0,0.159)),vec2(0.063),40)
      let b=form.ellipse(translate(c),vec2(0.059),40)
      let d=form.ellipse(translate(c),vec2(0.053),40)
      let e=form.ellipse(translate(c-vec3(0.0,0.0,0.102)),vec2(0.048),40)
      form.bridge(a,b,40,true,false)
      form.bridge(d,e,40,true,false)
      form.cap(e,40,false)
    }
  }
  form.bezel(translate(vec3(0.0,0.212,2.155)),vec3(0.812,0.114,0.116),0.094,0.028,4)
  form.bezel(translate(vec3(0.0,0.536,2.228)),vec3(0.247,0.061,0.033),0.013,0.006,3)
}
material Composite {
  surface(f) {
    let q=f.local
    let p=vec2(q.x+q.y,q.x-q.y)*219.0
    let w=sin(p.x*TAU)*sin(p.y*PI)
    let near=1.0-smoothstep(0.9,3.9,f.dist)
    let foil=smoothstep(0.273,0.316,q.y)
    let paint=mix(#0c0d10,#464651,foil)
    return Surface{normal:f.normal,albedo:paint*(1.0+w*near*0.56),rough:0.37+0.082*near*w,metal:0.523,ao:0.28+0.64*foil,clearcoat:foil*0.36}
  }
}
// The stamping, seam and optical assembly share one datum in metres.
// The panel bows both along its width and along its height.
spline press {
  0.145:-0.023, 0.24:-0.023, 0.3:0, 0.344:0.032,
  0.379:0.047, 0.415:0.045, 0.44:0.029, 0.463:0.028,
  0.51:0.023, 0.598:0.005, 0.645:0.004, 0.70:0.013,
  0.767:0.026, 0.815:0.024, 0.839:0.009, 0.857:0
}
fn pressing(x:f32,y:f32)->vec3 {
  let w=sideX(END,y)
  let a=abs(x)
  let pocket=(1.0-smoothstep(0.258,0.354,a))*smoothstep(0.452,0.48,y)*(1.0-smoothstep(0.604,0.638,y))
  let d=press(y)-0.036*pocket
  let factor=(1.0-smoothstep(w-0.127,w,a))*(1.0-smoothstep(0.8,0.836,y))
  return skin(x,y,END)+vec3(0.0,0.0,d*factor)
}
// Each third point coincides with the side or deck lattice. Subdivided
// samples stay on the shared chord even when the adjoining patch is coarser.
fn shoulder(s:f32,j:i32)->vec3 {
  return deck(s,END,f32(j)/16.0)
}
fn edge(s:f32,i:i32)->vec3 {
  let y=mix(BASE,hull(END).y,1.0-pow(1.0-f32(i)/13.0,1.7))
  return flank(s,END,y)
}
fn rearSheet(s:f32){
  var prev=0
  for j in 0..49 {
    let u=f32(j)/48.0
    let top=mix(shoulder(s,j/3),shoulder(s,min(16,j/3+1)),f32(j%3)/3.0)
    var first=0
    for k in 0..40 {
      let t=1.0-pow(1.0-f32(k)/39.0,1.7)
      let y=mix(BASE,top.y,t)
      let x=s*u*(sideX(END,y)+(sideX(END,hull(END).y)-sideX(END,top.y))*smoothstep(0.77,0.836,y))
      var q=pressing(x,y)
      if k==39 {q=top}
      if j==48 {
        let seam=mix(edge(s,k/3),edge(s,min(13,k/3+1)),f32(k%3)/3.0)
        if k%3==0 {require(distance(q,seam)<0.0001,"rear and fender edges disagree")}
        q=seam
      }
      let tx=pressing(x+0.001,y)-pressing(x-0.001,y)
      let ty=pressing(x,y+0.001)-pressing(x,y-0.001)
      let n=vert_full(q,normalize(cross(tx,ty)),vec2(x,y))
      if k==0 {first=n}
    }
    if j>0 {form.bridge(prev,first,40,false,s>0.0)}
    prev=first
  }
}
// Rear closure. Tangency and lip stations follow the existing deck.
spline shut {
  0:[0,0.449],0.44:[0.414,0.449],0.55:[0.508,0.45]
  0.64:[0.56,0.472],0.72:[0.583,0.517],0.86:[0.601,0.671],1:[0.619,0.845]
}
fn closure(s:f32,t:f32)->vec3 {
  let q=shut(t)
  return pressing(s*q.x,q.y)+vec3(0.0,0.0,0.0022)
}
fn panelJoint(s:f32) {
  var prev=-1
  for i in 0..64 {
    let t=f32(i)/63.0
    let a=closure(s,t)
    let d=closure(s,t+0.002)-closure(s,t-0.002)
    let h=form.loopAt(a,d,vec3(0.0,0.0,1.0),0.00215,6)
    if prev>=0 {form.bridge(prev,h,6,true,false)}
    prev=h
  }
  for j in 0..18 {
    let z=END-f32(j)*0.032
    let x=0.619-0.029*f32(j)/17.0
    let h=form.loopAt(deck(s,z,x/sideX(z,hull(z).y)),vec3(0.0,0.0,-1.0),vec3(0.0,1.0,0.0),0.0027,6)
    if j>0 {form.bridge(prev,h,6,true,false)}
    prev=h
  }
}
// Optical shell. Each station holds the lower and upper tangent lines.
// Rounded corners and end returns continue into the rear quarter.
spline aperture {
  0:[0.659,0.669], 0.017:[0.65,0.672], 0.096:[0.621,0.679]
  0.205:[0.604,0.691], 0.422:[0.606,0.71], 0.568:[0.597,0.731]
  0.754:[0.561,0.752], 0.885:[0.564,0.761],0.945:[0.582,0.752]
  0.977:[0.608,0.739],1:[0.622,0.735]
}
fn optics(s:f32,u:f32,v:f32,d:f32)->vec3 {
  let a=aperture(u)
  let x=0.288+0.606*u-0.044*smoothstep(0.75,1.0,u)*(v-0.56)*(v-0.56)*4.0
  let y=mix(a.x,a.y,v)
  let bevel=0.011*(1.0-4.0*(v-0.5)*(v-0.5))
  let z=2.294-0.125*x*x*x*x+0.009*sin(u*PI)-0.018*smoothstep(0.83,1.0,u)+bevel
  return vec3(s*x,y,z+d)
}
fn shield(s:f32,shell:bool) {
  var prev=-1
  for i in 0..37 {
    let u=f32(i)/36.0
    var first=0
    for j in 0..9 {
      let v=f32(j)/8.0
      let depth=if shell {0.0025} else {-0.0075}
      let k=vert_full(optics(s,u,v,depth),vec3(0.0),vec2(u,v))
      if j==0 {first=k}
    }
    if prev>=0 {form.bridge(prev,first,9,false,s>0.0)}
    prev=first
  }
}
mesh Lens {
  crease(65deg)
  for i in 0..2 {shield(f32(2*i-1),true)}
}
mesh Reflector {
  for i in 0..2 {shield(f32(2*i-1),false)}
}
mesh Gasket {
  seal()
  for m in 0..2 {
    let s=f32(2*m-1)
    panelJoint(s)
    for j in 0..2 {
      let x=s*mix(0.297,0.748,f32(j))
      let pt=pressing(x,0.381)+vec3(0.0,0.0,0.002)
      let basis=transform(pt,yaw(0.5*x*x*x),vec3(1.0))
      let outer=form.ellipse(basis,vec2(0.011),24)
      let inner=form.ellipse(basis,vec2(0.0097),24)
      form.bridge(outer,inner,24,true,false)
    }
    var prev=-1
    for i in 0..37 {
      let u=f32(i)/36.0
      let a=optics(s,u,0.0,0.001)
      let b=optics(s,u,1.0,0.001)
      let k=vert(a+vec3(0.0,-0.012,-0.068))
      vert(a+vec3(0.0,-0.006,-0.004))
      vert(a)
      vert(b)
      vert(b+vec3(0.0,0.006,-0.004))
      vert(b+vec3(0.0,0.012,-0.068))
      if i>0 {
        form.bridge(prev,k,3,false,s>0.0)
        form.bridge(prev+3,k+3,3,false,s>0.0)
      } else {form.cap(k,6,s<0.0)}
      if i==36 {form.cap(k,6,s>0.0)}
      prev=k
    }
    // Vertical separation in the lamp is aligned with the stamped hatch.
    prev=-1
    for i in 0..13 {
      let v=f32(i)/12.0
      let u=0.518+(v-0.5)*0.028
      prev=form.ribbon(prev,optics(s,u-0.003,v,0.003),optics(s,u+0.003,v,0.003),s<0.0)
    }
  }
}
// A continuous light guide. Repeated sweeps share one set of control points.
spline guide {
  0:[0.075,0.72], 0.26:[0.449,0.677], 0.43:[0.631,0.645]
  0.62:[0.775,0.798],0.704:[0.839,0.76],0.765:[0.841,0.63]
  0.87:[0.810,0.398],0.94:[0.776,0.236],1:[0.744,0.201]
}
fn pipePoint(s:f32,param:f32,i:f32)->vec3 {
  let t=saturate(param)
  let q=guide(t)
  let dir=normalize((guide(t+0.001)-guide(t-0.001))*vec2(0.606,0.172))
  let step=mix(0.008,0.013,smoothstep(0.21,0.76,t))
  let uv=q+vec2(-dir.y,dir.x)*i*step/vec2(0.606,0.172)
  require(uv.x>0.0 && uv.x<1.0 && uv.y>0.0 && uv.y<1.0,"light guide leaves its housing")
  return optics(s,uv.x,uv.y,-0.0027)
}
mesh Tail {
  seal()
  for m in 0..2 {
    let s=f32(2*m-1)
    for j in 0..3 {
      let l=f32(j-1)
      var prev=-1
      for k in 0..77 {
        let t=f32(k)/76.0
        let a=pipePoint(s,t,l)
        let b=pipePoint(s,t+0.001,l)-pipePoint(s,t-0.001,l)
        let normal=normalize(cross(vec3(0.0,0.0,1.0),b))
        if j>0 {require(dot(a-pipePoint(s,t,l-1.0),normal)*s>0.002,"paired guides cross or touch")}
        let r=0.00094+0.00031*smoothstep(0.2,0.77,t)
        prev=form.ribbon(prev,a-normal*r,a+normal*r,true)
      }
    }
    var prev=-1
    for i in 0..18 {
      let u=0.564+0.141*f32(i)/17.0
      prev=form.ribbon(prev,optics(s,u,0.152,-0.004),optics(s,u,0.185,-0.004),s>0.0)
    }
  }
}
material Garnet {
  surface(f) {
    let u=f.uv.x
    let v=f.uv.y
    let a=smoothstep(0.1,0.32,v)*(1.0-smoothstep(0.84,0.97,v))
    let row=smoothstep(0.080,0.095,v)*(1.0-smoothstep(0.322,0.34,v))
    let stripe=0.21+0.79*smoothstep(-0.84,0.9,sin(v*155.0))
    let inset=smoothstep(0.1,0.14,u)*(1.0-smoothstep(0.482,0.499,u))
    let reflector=row*(0.32+0.68*stripe)*(0.39+0.61*inset)
    let stripe2=smoothstep(0.72,0.87,cos(v*80.0))*(1.0-smoothstep(0.0,0.849,u))
    let ribs=0.72+0.28*cos(u*432.0)*cos(v*139.0)
    return Surface{normal:f.normal,albedo:mix(#10020b,#3b000e,a),rough:0.29,metal:0.52,glow:#920512*(0.051+a*stripe2*0.097+reflector*ribs*0.805)}
  }
}
material Crystal blend {
  surface(f) {
    let a=abs(f.uv-vec2(0.5))*2.0
    let low=1.0-saturate(dot(f.view,f.normal))
    let edge=smoothstep(0.83,1.0,max(a.y,a.x))
    return Surface{normal:f.normal,albedo:#440415,metal:0.24,rough:0.145,opacity:0.23+0.31*edge+0.44*low,clearcoat:0.7}
  }
}
fn badge(c:vec3,w:f32,h:f32,s:f32){
  let b=vec3(0.0,h,0.0)
  let a=vec3(s*w,0.0,0.0)
  let n=vert_full(c-a+b,vec3(0.0,0.0,s),vec2(0.0,0.0))
  vert_full(c-a-b,vec3(0.0,0.0,s),vec2(0.0,1.0))
  vert_full(c+a-b,vec3(0.0,0.0,s),vec2(1.0,1.0))
  vert_full(c+a+b,vec3(0.0,0.0,s),vec2(1.0,0.0))
  quad(n,n+1,n+2,n+3)
}
mesh Marks {
  badge(vec3(0.0,0.444,-2.288),0.086,0.017,-1.0)
  badge(vec3(0.0,0.7,2.283),0.125,0.014,1.0)
  badge(vec3(0.0,0.536,2.2688),0.208,0.044,1.0)
  badge(vec3(0.449,0.748,2.288),0.057,0.013,1.0)
}
material Word blend {
  surface(f){
    let uv=f.uv
    let plate=f.local.z>0.0 && f.local.y<0.57
    if plate {
      let t=label_mask("U · GT 052",0,(uv-vec2(0.159,0.127))/vec2(0.785,0.75),0.0)
      let sig=uv.x<0.092
      let base=if sig {#19397a} else {mix(#eef2f1,#080910,t)}
      return Surface{normal:f.normal,albedo:base,rough:0.49,metal:0.09}
    }
    let small=f.local.x>0.371
    let mask=if small {label_mask("S  /  GT",0,uv,0.0)} else {label_mask("S A B L E",0,uv,0.0)}
    let edge=if small && uv.x<0.255 {#de1420} else {#171b21}
    return Surface{normal:f.normal,albedo:edge,rough:0.249,metal:0.74,opacity:mask}
  }
}
material Led {surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz,unlit:true,glow:f.tint.xyz}}}
part Body(c:vec3){
  place Coachwork with Paint tint vec4(c,1.0)
  place Returns with Ink
  place Lining with Hide
}
part Greenhouse(c:vec3){
  place Roof with Paint tint vec4(c,1.0)
  place Screen with Glass
  place Surround with Ink
}
part Exterior(c:vec3){
  place Shutlines with Indent
  place Detail with Paint tint vec4(c,1.0)
  place Inlay with Trim
  place Louvres with Ink
}
part Undertray(){
  place Aero with Ink
  place Pipes with Trim
  place Diffuser with Composite
}
part Projectors(){
  place Headlamps with Ink
  place Beam with Led tint vec4(#bcf5ff*3.8,1.0)
}
part Optics(e:f32){
  place Gasket with Indent
  place Reflector with Garnet at translate(vec3(0.0,0.0,e*0.11))
  place Tail with Led at translate(vec3(0.0,0.0,e*0.21)) tint vec4(#ff3651*2.77,1.0)
  place Lens with Crystal at translate(vec3(0.0,0.0,e*0.39))
}
part Brakes(){
  place Caliper with Red
  place Rotor with Disc
}
part Wheel(e:f32){
  place Tyre with Rubber at translate(vec3(0.0,0.0,0.39*e))
  place Forging with Trim at translate(vec3(0.0,0.0,0.16*e))
  place Barrel with Ink at translate(vec3(0.0,0.0,0.16*e))
  mount Brakes()
}
// Local Z points out of each wheel, independent of which side is fitted.
pub part Coupe(c:vec3,e:f32){
  mount Body(c)
  mount Greenhouse(c) at translate(vec3(0.0,e*0.95,0.0))
  place Cockpit with Hide at translate(vec3(0.0,e*0.34,0.0))
  mount Exterior(c)
  mount Undertray() at translate(vec3(0.0,-e*0.085,e*0.24))
  mount Projectors() at translate(vec3(0.0,0.0,-e*0.54))
  mount Optics(e) at translate(vec3(0.0,0.0,e*0.43))
  place Marks with Word
  for i in 0..4 {
    let s=f32(2*(i%2)-1)
    let hub=vec3(s*(TRACK+0.34*e),R,AXLE*f32(2*(i/2)-1))
    mount Wheel(e) at transform(hub,yaw(s*90deg),vec3(1.0))
  }
}
