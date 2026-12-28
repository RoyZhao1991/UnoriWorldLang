use contact from "std/contact"

struct Sample {classification:vec4,patch:vec4,direction:vec4}
fn inspect(ac:vec4,ah:vec4,aq:vec4,bc:vec4,bh:vec4,bq:vec4)->Sample{
  let a=contact.Box{center:ac.xyz,half:ah.xyz,rot:quat(aq.xyz,aq.w)}
  let b=contact.Box{center:bc.xyz,half:bh.xyz,rot:quat(bq.xyz,bq.w)}
  let r=contact.relate(a,b)
  return Sample{
    classification:vec4(f32(r.status),f32(r.kind),f32(r.axis),f32(r.otherAxis)),
    patch:vec4(r.area,r.widthA,r.widthB,contact.surface(a)),
    direction:vec4(r.normal,contact.surface(b))}
}

input centerA:vec4=vec4(0.0)
input halfA:vec4=vec4(1.0)
input turnA:vec4=vec4(0.0,0.0,0.0,1.0)
input centerB:vec4=vec4(0.0)
input halfB:vec4=vec4(1.0)
input turnB:vec4=vec4(0.0,0.0,0.0,1.0)
output classification:vec4=vec4(0.0)
output patch:vec4=vec4(0.0)
output direction:vec4=vec4(0.0)
on tick(dt){
  let a=inspect(centerA,halfA,turnA,centerB,halfB,turnB)
  classification=a.classification
  patch=a.patch
  direction=a.direction
}

storage poses:[vec4;402]
storage observed:[vec4;201]
compute compare(index,step,dt) tick -> observed{
  let k=index%67*6
  let a=inspect(poses[k],poses[k+1],poses[k+2],poses[k+3],poses[k+4],poses[k+5])
  if index<67{return a.classification}
  if index<134{return a.patch}
  return a.direction
}
