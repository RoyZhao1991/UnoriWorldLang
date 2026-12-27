// Two far-apart districts share one physical pool of block transforms.
use s from "std/streaming" with {TILES:2,LEVELS:1}
use p from "std/planet"
use meshset from "std/stock"
const ORIGIN:p.Address=p.Address{x:180000000}
const LIMIT:s.Settings=s.Settings{limit:s.Cost{cpu:1024,gpu:4096}}
state frame:i32=0
state loaded:i32=0
state freed:i32=0
state owner:i32= -1
state blocks:[vec4;64]=[vec4(0.0);64]
fn district(i:i32)->p.Address{return p.move(ORIGIN,vec3(2048.0*f32(i),0.0,-15.0))}
fn visit(i:i32){
  let v=s.View{eye:p.move(ORIGIN,vec3(2048.0*f32(i),0.0,0.0)),far:60.0}
  s.update(v,v,LIMIT,0.0)
  for k in 0..2{
    let a=s.page(k,0)
    if a.phase==s.DROP || a.phase==s.CANCEL{
      if k==owner{
        for j in 0..64{blocks[j]=vec4(0.0)}
        owner= -1
        freed+=1
      }
      s.release(k,0,a.ticket)
    }
  }
  s.update(v,v,LIMIT,0.0)
  let req=s.page(i,0)
  if req.phase==s.REQUEST && owner<0{
    for j in 0..64{
      let h=0.35+0.07*f32((j*7+i*11)%13)
      blocks[j]=vec4(f32(j%8)-3.5,h-0.8,f32(j/8)-18.5,h)
    }
    owner=i
    loaded+=1
    s.complete(i,0,req.ticket)
    s.update(v,v,LIMIT,0.0)
  }
}
on start{
  for i in 0..2{
    s.bounds(i,district(i),7.0)
    s.level(i,0.0,s.Cost{cpu:1024,gpu:4096})
  }
  visit(0)
}
on tick(_dt){frame+=1;visit((frame/90)%2)}
on view(_a){
  camera{eye:vec3(0.0,0.0,0.0),look:vec3(0.0,0.0,-1.0),fov:60deg,range:60.0}
  if owner>=0 && s.page(owner,0).weight>0.0{
    for j in 0..64{
      let b=blocks[j]
      draw meshset.Block with meshset.Brushed at transform(b.xyz,NO_ROTATION,vec3(0.34,b.w,0.34)) tint vec4(0.14,0.4+b.w*0.2,0.78,1.0)
    }
  }
}
