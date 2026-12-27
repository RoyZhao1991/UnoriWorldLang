// Continuum. Every sample on the knot keeps its own ID through the sphere.
use sampling from "std/sampling"
use motion from "std/change"
use pick from "std/selection"
use n from "std/noise"
use form from "std/form"
program "Continuum" {tick_rate:60hz,frame_ms:16.667}
universe {adaptive:false,pauseKey:"Space"}
const N:i32=65536
const FOV:f32=0.76
const UP:vec3=vec3(0.0,1.0,0.0)

// A closed trefoil tube, with a subtly fluted cross section. No
// corresponding vertex order or UV layout is assumed on the globe.
fn spine(t:f32)->vec3{
  let r=1.28+0.49*cos(3.0*t)
  return vec3(-r*sin(2.0*t),r*cos(2.0*t)-0.12,0.58*sin(3.0*t))
}
mesh Knot{
  for i in 0..360{
    let t=f32(i)*(TAU/360.0)
    let d=normalize(spine(t+0.001)-spine(t-0.001))
    let u=normalize(cross(d,vec3(0.0,0.0,1.0)))
    let v=cross(d,u)
    for j in 0..32{
      let a=f32(j)*(TAU/32.0)
      let tube=0.25+0.014*cos(8.0*a-24.0*t)
      vert(spine(t)+(u*cos(a)+v*sin(a))*tube)
    }
  }
  for i in 0..360{
    let row=i*32
    let other=((i+1)%360)*32
    for j in 0..32{
      let k=(j+1)%32
      quad(row+j,row+k,other+k,other+j)
    }
  }
}
mesh Globe{
  let north=vert(vec3(0.0,1.45,0.0))
  for j in 1..64{
    let u=f32(j)*(PI/64.0)
    for i in 0..128{
      let v=f32(i)*(TAU/128.0)
      vert(vec3(sin(u)*cos(v),cos(u),sin(u)*sin(v))*1.45)
    }
  }
  let south=vert(vec3(0.0,-1.45,0.0))
  for j in 0..62{form.bridge(1+j*128,129+j*128,128,true,false)}
  for i in 0..128{
    let k=(i+1)%128
    tri(north,1+k,1+i)
    tri(south,south-128+i,south-128+k)
  }
}
const source:[vec4;N]=sample_mesh(Knot,"surface")
const target:[vec4;N]=sample_mesh(Globe,"surface")
const matches:[vec4;N]=match_samples(source,target)
storage a:[vec4;N] from source
storage b:[vec4;N] from target
storage links:[vec4;N] from matches

// The displayed clock, camera and selection all run on the fixed tick.
output elapsed:f32=0.0
output phase:f32=0.0
output hit:vec4=vec4(-1.0)
output saved:bool=false
state store:bool=false
state recall:bool=false
checkpoint when store restore when recall
on key "KeyS" down{store=true;saved=true;recall=false}
on key "KeyR" down{if saved && !store{recall=true}}
state previous:f32=0.0
state pointer:vec2=vec2(0.0)
state click:bool=false
state requested:bool=false
state query:vec4=vec4(0.0)
state timing:vec4=vec4(0.0)
on pointer down(p,_button){pointer=p;click=true}
fn phaseAt(t:f32)->f32{
  return saturate((0.5-0.5*cos(TAU*fract(t/18.0))-0.13)/0.74)
}
on tick(dt){
  if click{
    previous=phase
    query=vec4(pointer,elapsed,1.0)
  }else if requested{query=vec4(query.xyz,0.0)}
  requested=click
  click=false
  elapsed+=dt
  phase=phaseAt(elapsed)
  timing=vec4(elapsed,phase,0.0,0.0)
}
storage scene:[vec4;1] from timing
storage prior:[f32;1] from previous
storage request:[vec4;1] from query
storage selected:[vec4;1] from hit
storage points:[vec4;98304]
storage paint:[vec4;98304]
storage widths:[f32;98304]
storage localHits:[vec4;512]
storage result:[vec4;1]
fn eye(t:f32)->vec3{
  // Pull back while the two surfaces separate.
  let arc=phaseAt(t)
  let u=0.17+0.43*sin(t*0.29)
  let r=5.96+0.31*sin(0.37*t+0.25)+5.2*arc*(1.0-arc)
  return vec3(sin(u)*r,0.62*sin(t*0.42+0.2),cos(u)*r)
}
fn transport(i:i32,p:vec3,q:vec3,t:f32)->vec3{
  let progress=saturate(t*1.35-0.35*n.hash(i+317))
  let dir=normalize(p+q+vec3(0.001))
  let twist=vec3(-dir.y,dir.x,dir.z*0.25)
  let bend=dir*(0.12+0.94*n.hash(i+9))+twist*(0.24+0.68*n.hash(i+23))
  return sampling.path(p,q,bend,progress)
}
// Twelve fine inclined orbits. A narrow pulse travels along each.
fn orbit(i:i32,t:f32)->vec3{
  let strand=i/2048
  let group=f32(strand/4)
  let j=f32(strand%4)-1.5
  let u=(f32(i%2048)+0.5)*(TAU/2048.0)+0.098*t
  let a=0.32+group*0.84+0.05*sin(0.22*t+j)+j*0.009
  let r=2.45+0.23*group+j*0.037
  let x=r*cos(u)
  let y=(0.31+0.22*group+0.026*j)*sin(u)
  return vec3(x*cos(a)-y*sin(a),x*sin(a)+y*cos(a),r*sin(u))
}
fn star(i:i32,t:f32)->vec3{
  return vec3(15.0*(n.hash(i+121)-0.5),8.0*(n.hash(i+429)-0.5),7.2*(n.hash(i+37)-0.62))
    +vec3(0.06*sin(t*0.2+f32(i)),0.0,0.28*sin(0.11*t))
}
// Frame kernels also run on the very first image, before any simulation.
compute placePoint(i) frame -> points{
  let t=scene[0].x
  if i<N{
    let pair=sampling.decode(links[i])
    let p=transport(i,a[pair.source].xyz,b[pair.target].xyz,scene[0].y)
    return vec4(p,1.0)
  }
  if i<90112{return vec4(orbit(i-N,t),1.0)}
  return vec4(star(i,t),1.0)
}
compute lightPoint(i) frame -> paint{
  let t=scene[0].x
  let p=points[i].xyz
  let coin=n.hash(i+451)
  let ice=vec3(0.082,0.72,1.18)
  let gold=vec3(1.34,0.73,0.24)
  let nearSide=dot(p,normalize(eye(t)))
  if i<N{
    if f32(i+1)==selected[0].x{return vec4(6.0,1.9,0.45,1.0)}
    let g=motion.ease(scene[0].y)
    let distanceMark=sin(p.x*6.0+p.y*3.0-p.z*3.0-t*0.72)
    let warm=smoothstep(-0.21,0.18,p.y*0.88-p.x*0.47+p.z*0.44+0.15*distanceMark)
    let color=mix(ice,gold,warm)
    let spark=smoothstep(0.92,1.0,coin)
    let lane=smoothstep(0.88,1.0,cos(32.0*p.y+6.0*p.x+p.z*4.0))
    let depth=0.15+0.85*smoothstep(-0.83,0.72,nearSide)
    let meridian=smoothstep(0.91,1.0,cos(24.0*atan2(p.x,p.z)+p.y*2.3))
    let shell=mix(1.0,0.37+0.77*lane+0.56*meridian,g)
    let power=depth*(0.34+0.45*lane+2.4*spark)*shell
    return vec4(mix(color,vec3(1.4,1.34,1.12),spark*0.71)*power,0.82)
  }
  if i<90112{
    let j=i-N
    let a=f32(j/2048)
    let u=f32(j%2048)*(TAU/2048.0)
    let flare=smoothstep(0.965,1.0,cos(u*3.0-t*1.18+a*0.42))
    let color=if j/2048==0 || j/2048>=8{gold}else{ice}
    return vec4(color*(0.19+1.15*flare)*(0.87+0.28*nearSide),0.72)
  }
  let size=smoothstep(0.82,1.0,coin)
  let twinkle=0.55+0.3*sin(1.4*t+153.0*n.hash(i))
  return vec4(mix(ice,gold,n.hash(i+24))*twinkle*(0.07+0.75*size),0.64)
}
compute radius(i) frame -> widths{
  let coin=n.hash(i+451)
  if i<N{
    if f32(i+1)==selected[0].x{return 5.7}
    return 0.91+0.41*coin+0.76*smoothstep(0.965,1.0,coin)
  }
  if i<90112{return 0.95+0.33*coin}
  return 0.83+1.48*smoothstep(0.88,1.0,coin)
}
cloud {count:98304,baseId:1,positions:"points",colors:"paint",radii:"widths",life:0,radius:1.0,additive:true}

// Only the 65,536 mesh samples can acquire focus. Score the previously
// displayed geometry, not the new frame that follows the click.
compute find(i) tick -> localHits{
  let q=request[0]
  var best=pick.miss()
  if q.w<0.5{return best}
  let origin=eye(q.z)
  for j in 0..128{
    let k=i*128+j
    let pair=sampling.decode(links[k])
    let p=transport(k,a[pair.source].xyz,b[pair.target].xyz,prior[0])
    let uv=pick.project(origin,-origin,UP,tan(FOV*0.5),p)
    let delta=uv.xy-q.xy
    let d=dot(delta,delta)
    if uv.z>0.0 && d<0.00072{
      let score=d+uv.z*0.000046
      best=pick.nearest(best,vec4(f32(k+1),score,links[k].y,uv.z))
    }
  }
  return best
}
compute choose(i) tick -> result{
  var best=pick.miss()
  if request[0].w>0.5{
    for j in 0..512{best=pick.nearest(best,localHits[j])}
  }
  return best
}
readback tick -> hit=result[0] when requested

sky(d){
  let axis=vec3(-0.12,0.04,-1.0)
  let haze=exp(-3.0*dot(d-axis,d-axis))
  return vec3(0.0018,0.0032,0.0075)+haze*vec3(0.0023,0.009,0.019)
}
on view(_a){
  camera{eye:eye(elapsed),look:vec3(0.0),fov:FOV,near:0.1,range:30.0}
  sun{dir:vec3(-0.4,0.6,0.7),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.23,vignette:0.34,exposure:1.0}
  let id=i32(hit.x)
  if id>0 && id<=N{
    let i=id-1
    let link=sampling.decode(matches[i])
    let p=transport(i,source[link.source].xyz,target[link.target].xyz,phase)
    let q=hud_project(p)
    let right=q.x<hud_size().x-136.0
    let side=if right{1.0}else{-1.0}
    let rise=if q.y>88.0 && (q.y<360.0 || q.y>632.0){-1.0}else{1.0}
    let delta=vec2(44.0*side,60.0*rise)
    let tail=q.xy+delta
    let c=vec4(0.98,0.90,0.69,0.9)
    line(q.xy+delta*0.125,tail,1.0,c)
    line(tail,tail+vec2(10.0*side,0.0),1.0,c)
    let anchor=tail+vec2(16.0*side,0.0)
    let align=if right{LEFT}else{RIGHT}
    text(anchor+vec2(0.5,1.0),15.0,vec4(0.0,0.0,0.0,0.92),align,"{id}")
    text(anchor,15.0,c,align,"{id}")
  }
}
