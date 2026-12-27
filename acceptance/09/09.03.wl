// 65,536 points. Region and business filters share one GPU bitset.
// Each GPU invocation packs 32 hits. The CPU receives the full mask.
use s from "std/selection"
universe {adaptive:false}
input cornerA:vec2=vec2(-0.5)
input cornerB:vec2=vec2(0.5)
input lasso:bool=false
input required:i32=0
input low:f32=0.0
input high:f32=255.0
state drawing:bool=false
state dragged:bool=false
state begin:vec2=vec2(0.0)
state end:vec2=vec2(0.0)
state area:vec4=vec4(0.0)
state rule:vec4=vec4(0.0)
state polygon:[vec2;32]=[vec2(0.0);32]
state sides:i32=4
state mask:[i32;2048]=[0;2048]
output total:i32=0
output first:i32= -1
storage bounds:[vec4;1] from area
storage filter:[vec4;1] from rule
storage path:[vec2;32] from polygon
storage dots:[vec4;65536]
storage words:[i32;2048]
storage colors:[vec4;65536]
storage summary:[i32;2]
on start{
  polygon[0]=vec2(-0.5,0.0)
  polygon[1]=vec2(0.0,0.5)
  polygon[2]=vec2(0.5,0.0)
  polygon[3]=vec2(0.0,-0.5)
}
on pointer down(p,_b){begin=p;end=p;drawing=true;dragged=true;if lasso{sides=1;polygon[0]=p}}
on pointer move(p,_delta){
  if drawing{
    end=p
    if lasso && sides<32 && distance(p,polygon[sides-1])>0.04{polygon[sides]=p;sides+=1}
  }
}
on pointer up(p,_b){end=p;drawing=false}
on tick(_dt){
  area=if dragged{vec4(begin,end)}else{vec4(cornerA,cornerB)}
  rule=vec4(f32(required),low,high,if lasso{f32(sides)}else{0.0})
}
compute seed(i) start -> dots{
  return vec4((f32(i%256)-127.5)/32.0,(f32(i/256)-127.5)/32.0,0.0,1.0)
}
compute selectGroup(i) tick -> words{
  let r=filter[0]
  let a=bounds[0]
  let n=i32(r.w)
  var flags=0
  for k in 0..32{
    let id=i*32+k
    if !s.matches(id%8,i32(r.x),f32(id/256),r.y,r.z){continue}
    let p=s.project(vec3(0.0,0.0,4.0),vec3(0.0,0.0,-1.0),vec3(0.0,1.0,0.0),1.0,dots[id].xyz)
    if p.z<=0.0{continue}
    var inside=s.rect(p.xy,a.xy,a.zw)
    if n>0{
      inside=false
      if n>=3{
        for j in 0..n{
          if s.crossing(p.xy,path[j],path[(j+1)%n]){inside=!inside}
        }
      }
    }
    if inside{flags=flags | (1<<k)}
  }
  return flags
}
fn chosen(id:i32)->bool{return (words[id/32] & (1<<(id%32)))!=0}
compute countAndFirst(i) tick -> summary {
  var count=0
  for j in 0..2048{
    var bits0=words[j]
    if bits0==0{continue}
    if i==1{
      for k in 0..32{if (bits0 & (1<<k))!=0{return j*32+k}}
    }
    for k in 0..32{
      if bits0==0{break}
      bits0=bits0 & (bits0-1)
      count+=1
    }
  }
  return if i==1{-1}else{count}
}
compute paint(i) tick -> colors{
  return if chosen(i){vec4(1.0,0.65,0.08,1.0)}else{vec4(0.08,0.32,0.7,0.6)}
}
readback tick -> mask = words[0]
readback tick -> total = summary[0]
readback tick -> first = summary[1]
cloud {count:65536,positions:"dots",colors:"colors",life:0,radius:0.85}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,4.0),look:vec3(0.0),fov:90deg}
  text(vec2(16.0,24.0),18.0,vec4(1.0),LEFT,"{total}")
}
