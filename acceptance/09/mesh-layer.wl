// Bounded transparent picking and a small ray-traced display. Both use
// the same WL trace. A camera starts in air outside all closed media.
use p from "std/pickmesh"
use s from "std/selection"
use stock from "std/stock"
program "Nested glass" {tick_rate:30hz}
const solid:[vec4;36]=mesh_triangles(stock.Block)
const sheet:[vec4;6]=mesh_triangles(stock.Panel)
input cursor:vec2=vec2(0.093,0.035)
input glass:f32=1.53
input core:f32=1.21
input offset:f32=0.0
input shutter:f32=0.48
input through:bool=false
input layers:i32=31
input cutoff:f32=0.0
input segments:i32=12
input depth:i32=4
state mouse:vec2=vec2(0.0)
state clicked:bool=false
state params:[vec4;3]=[vec4(0.0);3]
state events:[vec4;12]=[vec4(0.0);12]
output ids:vec4=vec4(-1.0)
output color:vec4=vec4(0.0)
output counts:vec4=vec4(0.0)
storage controls:[vec4;3] from params
storage shells:[vec4;36] from solid
storage panes:[vec4;6] from sheet
storage report:[vec4;15]
storage image:[vec4;57600]

on pointer down(xy,_button){mouse=xy;clicked=true}
on tick(_dt){
  let g=clamp(glass,1.0,2.5)
  let c=clamp(core,1.0,2.5)
  let see=if through{1.0}else{0.0}
  let n=f32(clamp(segments,1,12))
  let levels=f32(clamp(depth,1,4))
  let dirty=g!=params[0].z || c!=params[0].w || see!=params[1].z || shutter!=params[1].w ||
    n!=params[2].x || levels!=params[2].y || offset!=params[2].z
  params[0]=vec4(if clicked {mouse} else {cursor},g,c)
  params[1]=vec4(f32(layers & 31),cutoff,see,shutter)
  params[2]=vec4(n,levels,offset,if dirty{1.0}else{0.0})
}
fn pose(id:i32)->Transform{
  if id==0{return Transform{pos:vec3(0.0,0.0,1.5),scale:vec3(1.55,1.10,0.72),rot:quat(0.0,0.1,0.0,0.994987437)}}
  if id==1{return Transform{pos:vec3(controls[2].z,0.0,1.5),scale:vec3(0.80,0.74,0.32),rot:quat(0.0,-0.04,0.0,0.999199680)}}
  if id==2{return Transform{pos:vec3(-0.35,0.0,-0.2),scale:vec3(2.8,2.3,1.0),rot:quat(0.0,0.0,0.12,0.992773892)}}
  if id==3{return Transform{pos:vec3(controls[1].w,0.0,-1.1),scale:vec3(0.46,3.1,1.0),rot:quat(0.0,0.0,-0.05,0.998749218)}}
  return Transform{pos:vec3(0.0,0.0,-2.0),scale:vec3(28.0,17.0,1.0)}
}
fn encounter(id:i32,o:vec3,d:vec3)->vec4{
  let ray=p.local(pose(id),o,d,0.0001,50.0)
  var hit=s.miss()
  if id<2{
    if !p.overlaps(ray,vec3(-1.00001),vec3(1.00001)){return hit}
    for j in 0..12{
      let k=j*3
      hit=p.closer(hit,p.face(ray,id,j,shells[k].xyz,shells[k+1].xyz,shells[k+2].xyz))
    }
  }else{
    for j in 0..2{
      let k=j*3
      hit=p.closer(hit,p.face(ray,id,j,panes[k].xyz,panes[k+1].xyz,panes[k+2].xyz))
    }
  }
  return hit
}
fn normal(h:vec4)->vec3{
  let t=pose(i32(h.x))
  let k=i32(h.z)*3
  let a=shells[k].xyz
  let n=cross(shells[k+1].xyz-a,shells[k+2].xyz-a)
  return h.w*normalize(quat_rotate(quat_normalize(t.rot),n/t.scale))
}
fn ior(id:i32)->f32{
  if id==0{return controls[0].z}
  if id==1{return controls[0].w}
  return 1.0
}
fn opacity(id:i32)->f32{
  if id==0{return 0.10}
  if id==1{return 0.07}
  if id==2{return 0.24}
  return 1.0
}
fn pigment(id:i32,q:vec3)->vec3{
  if id==0{return vec3(0.07,0.66,0.94)}
  if id==1{return vec3(0.94,0.79,0.32)}
  if id==2{return vec3(0.0,0.26,0.35)}
  if id==3{return vec3(1.0,0.23,0.04)}
  let xy=fract(q.xy*1.25+vec2(0.13,0.37))
  let ink=if xy.x<0.055 || xy.y<0.055 {vec3(0.14,0.28,0.36)} else {vec3(0.009,0.026,0.064)}
  let r=length(xy-vec2(0.5))
  return if r<0.26 {vec3(0.98,0.72,0.40)} else {ink}
}
struct Path{event:vec4,selected:vec4,rgba:vec4,stats:vec4}
// Color uses linear front-to-back compositing. Selection can pass an
// opaque sheet without making the sheet disappear in the display.
fn trace(xy:vec2,rank:i32)->Path{
  var o=vec3(0.0,0.0,5.0)
  var d=normalize(vec3(xy,-1.0))
  var event0=s.miss()
  var selected=vec4(-1.0)
  var n=0
  var picked=0
  var seen=0
  var traveled=0.0
  var rgb=vec3(0.0)
  var weight=1.0
  var stack=0
  var level=0
  var tir=0
  var status=1
  let mask=i32(controls[1].x)
  let limit=i32(controls[2].x)
  for j in 0..12{
    if j>=limit{break}
    var h=s.miss()
    for i in 0..5{h=p.closer(h,encounter(i,o,d))}
    if h.x<0.0{
      status=if level==0{0}else{2}
      break
    }
    let id=i32(h.x)
    n+=1
    traveled+=h.y
    o+=h.y*d
    let a=opacity(id)
    let bit=1<<id
    if a>=controls[1].y && (mask & bit)!=0 && (seen & bit)==0{
      if picked==0{selected=vec4(h.x,selected.yzw)}
      if picked==1{selected=vec4(selected.x,h.x,selected.zw)}
      if picked==2{selected=vec4(selected.xy,h.x,selected.w)}
      if picked==3{selected=vec4(selected.xyz,h.x)}
      seen=seen | bit
      picked+=1
    }
    rgb+=weight*a*pigment(id,o)
    weight*=1.0-a
    var action=0.0
    if id<2{
      // Low nibble is the current medium ID plus one, zero means air.
      let top=(stack & 15)-1
      let entering=h.w>0.0
      let next=if entering{id}else{((stack>>4) & 15)-1}
      if !entering && top!=id{status=2;action=3.0}
      else{
        let norm=normal(h)
        let bent=s.transmit(d,norm,ior(top)/ior(next))
        if dot(bent,bent)==0.0{
          d=normalize(d-2.0*dot(d,norm)*norm)
          action=2.0
          tir+=1
        }else if entering && level>=i32(controls[2].y){status=3;action=3.0}
        else{
          d=bent
          action=h.w
          if entering{stack=(stack<<4) | (id+1);level+=1}
          else{stack=stack>>4;level-=1}
        }
      }
    }
    if j==rank{event0=vec4(h.x,traveled,h.z,action)}
    if status>=2{break}
    if id==4 || (a==1.0 && controls[1].z==0.0){status=0;break}
  }
  rgb+=weight*vec3(0.02,0.033,0.06)
  return Path{event:event0,selected:selected,rgba:vec4(rgb,f32(status)),stats:vec4(f32(n),f32(picked),f32(tir),f32(level))}
}
compute pick(i) tick -> report{
  let path=trace(controls[0].xy,i)
  if i==12{return path.selected}
  if i==13{return path.rgba}
  if i==14{return path.stats}
  return path.event
}
readback tick -> events = report[0]
readback tick -> ids = report[12]
readback tick -> color = report[13]
readback tick -> counts = report[14]

// No need to retrace all 57,600 rays for cursor, layer or cutoff changes.
compute picture(i) tick -> image{
  if controls[2].w==0.0{return image[i]}
  let xy=vec2(f32(i%320)-159.5,89.5-f32(i/320))/90.0
  return trace(xy,-1).rgba
}
material Screen display{
  surface(f){
    let xy=f.world.xy*vec2(90.0,-90.0)+vec2(160.0,90.0)
    let k=clamp(i32(xy.x),0,319)+320*clamp(i32(xy.y),0,179)
    let c=if abs(f.world.x)<1.7777778 {image[k].xyz} else {vec3(0.0)}
    return Surface{normal:f.normal,albedo:c}
  }
}
world{
  place stock.Panel with Screen at Transform{pos:vec3(0.0,0.0,4.0),scale:vec3(8.0,2.0,1.0)}
}
on view(_a){
  camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0),fov:90deg}
  if clicked{
    let point=hud_project(vec3(mouse,4.0))
    circle(point.xy,2.5,vec4(1.0))
    let x=i32(ids.x)
    let y=i32(ids.y)
    let z=i32(ids.z)
    let w=i32(ids.w)
    let stop=i32(color.w)
    text(vec2(12.0,19.0),13.0,vec4(1.0),LEFT,"{x}  {y}  {z}  {w}   /   {stop}")
  }
}
