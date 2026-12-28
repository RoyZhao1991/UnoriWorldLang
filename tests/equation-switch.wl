// All switches vary between lanes and across steps. Each probe is usable
// from the Wasm ports as well as from the GPU storage path.
program "Switching equation probes" {tick_rate:60hz}
@equation(8) fn crank(x:f32,u:f32,k:f32,fifth:bool)->f32{
  let square=x*x
  let power=if fifth {square*square} else {square}
  return x*(1.0+k*power)-(1.0+k)*u
}

// Some switch settings have a non-symmetric Jacobian. One arm has no
// dependence on q and therefore contributes a zero column to both tangents.
fn shift(q:vec2,high:bool,active:bool)->vec2{
  return if high && !active {vec2(1.0,-2.0)} else {q.yx}
}
@equation fn balance(q:vec2,load:vec2,high:bool,active:bool)->vec2{
  let bias=shift(q,high,active)
  let force=if active {
    if high {vec2(2.0*q.x+q.y,q.x-2.0*q.y)} else {vec2(q.x+2.0*q.y,3.0*q.x-q.y)}
  } else {2.0*q+bias}
  return force-load
}

// The unselected square root is outside its real domain.
@equation fn signedRoot(x:f32,pos:bool)->f32{
  return if pos {sqrt(x)} else {sqrt(-x)}
}

const N:i32=257
fn probe(i:i32,frame:i32)->vec4{
  let slot=i/N
  let index=i%N
  let mode=(index+frame)%4
  let fifth=mode%2==1
  let high=mode>=2
  let level=(index*2+frame)%3
  let k=if level==0 {0.125} else if level==1 {0.5} else {1.0}
  let u=f32(index-128)/128.0
  if slot==0{
    let r=crank_solve(u,0.0000005,u,k,fifth)
    return vec4(r.point,r.det,r.residual,f32(r.status))
  }
  if slot==1{
    let j=crank_eval(u,u,k,fifth)
    let branch=signedRoot(if fifth {k} else {-k},fifth)
    return vec4(j.value,j.dx,crank(u,u,k,fifth),branch)
  }
  let target=vec2(u,k)
  let seed=target.yx
  if slot==2 || slot==3 {
    let j=balance_eval(seed,target,high,fifth)
    if slot==2 {return vec4(j.value,balance(seed,target,high,fifth))}
    return vec4(j.dx,j.dy)
  }
  let result=balance_solve(seed,0.000002,target,high,fifth)
  if slot==4 {return vec4(result.point,result.det,f32(result.status))}
  let r=f32(mode+1)
  let j=signedRoot_eval(if fifth {r*r} else {-r*r},fifth)
  return vec4(j.value,j.dx,result.residual)
}

storage results:[vec4;1542]
compute gather(i,step,_dt) tick -> results {return probe(i,step)}
input index:i32=0
input frame:i32=0
output fields:vec4=vec4(0.0)
on tick(dt){fields=probe(index,frame)}
on view(a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}
