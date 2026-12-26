// Profile functions. One cycle is a turn. Use spans(N,1) for N sharp sides.
pub fn wave(t:f32)->f32 { return sin(t*TAU) }
pub fn zigzag(t:f32)->f32 { return 1.0-4.0*abs(fract(t)-0.5) }
pub fn point(t:f32)->vec2 { return vec2(sin(TAU*t),cos(TAU*t)) }
pub fn polygon(t:f32,sides:i32)->vec2 {
  let n=f32(max(3,sides))
  let x=t*n
  return mix(point(floor(x)/n),point((floor(x)+1.0)/n),fract(x))
}
pub fn star(t:f32,tips:i32,inner:f32)->vec2 {
  let n=f32(max(2,tips)*2)
  let x=t*n
  let a=floor(x)
  let r=if i32(a)%2==0 { 1.0 } else { inner }
  return mix(point(a/n)*r,point((a+1.0)/n)*(1.0+inner-r),fract(x))
}
pub fn lathe(u:f32,y:f32,r:f32)->vec3 {
  let p=point(u)*r
  return vec3(p.x,y,p.y)
}

// Eight alternating arcs and lines (use spans(8,1)). halfSize is the
// outer extent, radius is measured in the same units.
pub fn rounded(t:f32,halfSize:vec2,radius:f32)->vec2 {
  let r=clamp(radius,0.0,min(halfSize.x,halfSize.y))
  let k=fract(t)*4.0
  let j=floor(k)
  let h=halfSize-vec2(r)
  let corner=point((j+0.5)*0.25)*1.41421356*h
  let next=point((j+1.5)*0.25)*1.41421356*h
  let phase=fract(k)*2.0
  return mix(corner,next,max(phase-1.0,0.0))+point((j+min(phase,1.0))*0.25)*r
}

// A circular sweep along a quadratic Bezier in the local XY plane.
// The endpoints must have different x coordinates and monotone x controls.
pub fn conduit(u:f32,v:f32,a:vec2,b:vec2,c:vec2,r:f32)->vec3 {
  let p=mix(a,b,v)
  let q=mix(b,c,v)
  let d=normalize(q-p)
  let ring=point(u)*r
  return vec3(mix(p,q,v)+vec2(-d.y,d.x)*ring.x,ring.y)
}

// Quintic Hermite segment. Derivatives use the unit interval, in the same
// direction at both ends. Evaluate from the nearer of the two endpoints.
pub fn fair(t:f32,a:vec3,b:vec3,da:vec3,db:vec3,dda:vec3,ddb:vec3)->vec3 {
  let back=t>0.5
  let s=if back { 1.0-t } else { t }
  let x=if back { b } else { a }
  let h=if back { a-b } else { b-a }
  let d=if back { -db } else { da }
  let e=if back { -da } else { db }
  let q=if back { ddb } else { dda }
  let r=if back { dda } else { ddb }
  let c3=10.0*h-6.0*d-4.0*e-1.5*q+0.5*r
  let c4= -15.0*h+8.0*d+7.0*e+1.5*q-r
  let c5=6.0*h-3.0*(d+e)+0.5*(r-q)
  return x+s*(d+s*(0.5*q+s*(c3+s*(c4+s*c5))))
}
