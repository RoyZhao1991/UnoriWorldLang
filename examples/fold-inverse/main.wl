use fold from "std/fold"
program "三次曲线的三个原像" {aspect:1.7777778}
input left:f32=1.0
input right:f32=3.0
output status:i32=fold.UNRESOLVED
output origin:f32=0.0
output offset:vec3=vec3(0.0)
output slopes:vec3=vec3(0.0)

world{
  let near=fold.inverse(1.0,1.0e-24)
  require(near.status==fold.THREE && near.offset.y<0.0 && near.offset.z>0.0,"the local pair must stay distinct")
  require(fold.inverse(0.0,1.0).status==fold.REPEATED,"a stationary point is a double root")
  require(fold.inverse(-1.0,2.0).status==fold.OUTSIDE,"target beyond the critical values")
}

state held:bool=false
state manual:bool=false
state level:f32=0.0
fn drag(p:vec2){
  manual=true
  level=saturate(0.5+p.y*360.0/380.0)
}
on pointer down(p,b){if b==0{held=true;drag(p)}}
on pointer move(p,_d){if held{drag(p)}}
on pointer up(_p,_b){held=false}
on key "KeyR" down{held=false;manual=false}

fn solve(){
  let a=if manual {level} else {left}
  let b=if manual {1.0-level} else {right}
  let result=fold.inverse(a,b)
  status=result.status
  origin=result.origin
  offset=result.offset
  slopes=fold.slopes(result)
}
on start{solve()}
on tick(_dt){solve()}

const INK:vec4=vec4(0.07,0.17,0.23,1.0)
const PALE:vec4=vec4(0.84,0.86,0.83,1.0)
const ACCENT:vec4=vec4(0.79,0.23,0.07,1.0)
fn point(x:f32,y:f32)->vec2{return vec2(390.0+500.0*x,550.0-380.0*y)}
on view(_a){
  rect(vec2(0.0),vec2(1280.0,720.0),vec4(0.98,0.98,0.95,1.0),0.0)
  text(vec2(94.0,56.0),30.0,INK,LEFT,"三次曲线的原像")
  text(vec2(1186.0,67.0),17.0,INK,RIGHT,"上下拖动水平线    ·    R 复位")
  for i in 0..2{
    let q=f32(i)
    line(point(-0.5,q),point(1.5,q),1.5,PALE)
    line(point(q,0.0),point(q,1.0),1.5,PALE)
    text(point(-0.58,q)-vec2(0.0,11.0),17.0,INK,LEFT,"{i}")
  }
  var prev=point(-0.5,1.0)
  for i in 1..201{
    let x=f32(i)*0.01-0.5
    let next=point(x,fold.cubic(x))
    line(prev,next,3.0,INK)
    prev=next
  }
  if status==fold.OUTSIDE{
    text(vec2(94.0,622.0),20.0,INK,LEFT,"目标在两个临界值之外")
    return
  }
  if status==fold.UNRESOLVED{
    text(vec2(94.0,622.0),20.0,INK,LEFT,"输入退化或浮点精度不足")
    return
  }
  // Convert to absolute coordinates only for display.
  let x=vec3(origin)+offset
  let y=fold.cubic(x.y)
  line(point(-0.55,y),point(1.55,y),2.0,ACCENT)
  circle(point(x.x,y),8.0,ACCENT)
  circle(point(x.y,y),8.0,ACCENT)
  circle(point(x.z,y),8.0,ACCENT)
  if status==fold.REPEATED{
    text(vec2(94.0,622.0),20.0,INK,LEFT,"临界值    ·    一个重根和一个单根")
  }else{
    text(vec2(94.0,622.0),20.0,INK,LEFT,"三个原像     {x.x:.5}     {x.y:.5}     {x.z:.5}")
  }
}
