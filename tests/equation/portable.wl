// The same functions run in Wasm through the ports and in a WebGPU kernel.
// Each request carries an initial point, equation number and residual tolerance.
program "Portable equation probes" {tick_rate:60hz}
input request:vec4=vec4(0.0,0.0,0.0,0.000002)
input params:vec4=vec4(0.25,0.75,4.0,2.0)
output field:vec4=vec4(0.0)
output column:vec4=vec4(0.0)
output root:vec4=vec4(0.0)
output report:vec4=vec4(0.0)
storage requests:[vec4;128]
storage constants:[vec4;128]
storage records:[vec4;512]

// Two material feeds with prescribed total mass and active component mass.
@equation fn mixture(q:vec2,p:vec4)->vec2{
  let total=q.x+q.y
  let active=p.x*q.x+p.y*q.y
  return vec2(total-p.z,active-p.w)
}

// A planar manipulator with relative elbow angle q.y.
@equation fn linkage(q:vec2,p:vec4)->vec2{
  let angle=q.x+q.y
  let axes=vec4(cos(q.x),sin(q.x),cos(angle),sin(angle))
  return vec2(p.x*axes.x+p.y*axes.z-p.z,p.x*axes.y+p.y*axes.w-p.w)
}

// A nonlinear elastic force law. A single load can have three equilibria.
@equation fn spring(q:f32,p:vec4)->f32{
  let u=(q-p.x)/p.y
  return u*(u*u-p.z)-p.w
}

// Recover a signed offset from an inverse-distance measurement.
@equation fn signal(q:f32,p:vec4)->f32{
  let distance=sqrt(q*q+p.x*p.x)
  return p.y/distance-p.z
}

// Lanes 0 and 1 retain the initial Jacobian by columns, plus a direct
// function call. Lanes 2 and 3 record the solver's final point and metadata.
fn inspect(a:vec4,p:vec4,lane:i32)->vec4{
  if a.z==0.0{
    if lane<2{
      let e=mixture_eval(a.xy,p)
      if lane==0{return vec4(e.value,e.dx)}
      return vec4(e.dy,mixture(a.xy,p))
    }
    let r=mixture_solve(a.xy,a.w,p)
    if lane==2{return vec4(r.point,r.residual)}
    return vec4(r.det,f32(r.status),f32(r.iterations),0.0)
  }
  if a.z==1.0{
    if lane<2{
      let e=linkage_eval(a.xy,p)
      if lane==0{return vec4(e.value,e.dx)}
      return vec4(e.dy,linkage(a.xy,p))
    }
    let r=linkage_solve(a.xy,a.w,p)
    if lane==2{return vec4(r.point,r.residual)}
    return vec4(r.det,f32(r.status),f32(r.iterations),0.0)
  }
  if a.z==2.0{
    if lane<2{
      let e=spring_eval(a.x,p)
      if lane==0{return vec4(e.value,0.0,e.dx,0.0)}
      return vec4(0.0,0.0,spring(a.x,p),0.0)
    }
    let r=spring_solve(a.x,a.w,p)
    if lane==2{return vec4(r.point,0.0,r.residual,0.0)}
    return vec4(r.det,f32(r.status),f32(r.iterations),0.0)
  }
  if lane<2{
    let e=signal_eval(a.x,p)
    if lane==0{return vec4(e.value,0.0,e.dx,0.0)}
    return vec4(0.0,0.0,signal(a.x,p),0.0)
  }
  let r=signal_solve(a.x,a.w,p)
  if lane==2{return vec4(r.point,0.0,r.residual,0.0)}
  return vec4(r.det,f32(r.status),f32(r.iterations),0.0)
}
on tick(_dt){
  field=inspect(request,params,0)
  column=inspect(request,params,1)
  root=inspect(request,params,2)
  report=inspect(request,params,3)
}
compute probe(i) tick -> records{
  return inspect(requests[i/4],constants[i/4],i%4)
}
on view(_a){camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0)}}
