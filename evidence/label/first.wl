// A print behind the viewer, seen in a flat mirror.
// Arrows or a click select a title. Space removes the ink. M changes
// the label mip level. D unfolds the camera and reverses screen X.
use s from "std/stock"
use n from "std/noise"
program "山海  /  山水三题" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayTriangles:4,curve:"linear"}

state title:i32=0
state direct:bool=false
state printed:bool=true
state soft:bool=false
on key "ArrowRight" down {title=(title+1)%3}
on key "ArrowLeft" down {title=(title+2)%3}
on pointer down(_p,_button){title=(title+1)%3}
on key "Space" down {printed=!printed}
on key "KeyD" down {direct=!direct}
on key "KeyM" down {soft=!soft}
on key "KeyR" down {title=0;direct=false;printed=true;soft=false}
uniform edition:i32=0
uniform lod:f32=0.0
uniform ink:bool=true

fn hill(x:f32,s:f32)->f32 {
  let q=vec2(x,s)
  return 0.05*n.value2(q*9.0)+0.022*n.value2(q*27.0)+0.008*n.value2(q*93.0)
    +0.003*n.value2(q*285.0)
}
fn bell(x:f32)->f32{return exp(-x*x)}
fn bird(p:vec2)->f32 {
  let x=abs(p.x)
  return (1.0-smoothstep(0.75,1.0,x))*(1.0-smoothstep(0.04,0.145,abs(p.y+0.34*sin(x*2.6))))
}
fn landscape(p:vec2)->vec3 {
  let d=length((p-vec2(0.724,0.375))*vec2(1.777778,1.0))
  let paper=mix(#f8e5c1,#fff7e2,smoothstep(0.0,0.56,p.y))
  let sun=mix(#d83e24,#ffa85d,smoothstep(0.22,0.53,p.y))
  var c=mix(paper,sun,1.0-smoothstep(0.154,0.156,d))
  let x=p.x
  let y=p.y
  for i in 0..6 {
    let a=f32(i)
    let far=0.68+0.025*a
    let ridge=0.63+0.067*a-0.28*bell((x-far)*4.5)
      -0.22*bell((x-1.1+0.034*a)*6.0)
      +0.047*cos(14.0*x+2.3*a)+0.032*sin(27.0*x-1.51*a)-hill(x,2.9*a)
    let delta=y-ridge
    let body=mix(#568986,#071e2b,smoothstep(0.0,5.0,a))
    let veil=(0.61+0.25*smoothstep(0.01,0.14,delta))*(1.0-smoothstep(-0.6,4.6,a))
    let wash=mix(body,paper,veil)
    c=mix(c,wash,smoothstep(-0.0012,0.0012,delta))
  }
  let flock=bird((p-vec2(0.51,0.26))*vec2(73.0,41.0))
    +bird((p-vec2(0.555,0.23))*vec2(112.0,63.0))
    +bird((p-vec2(0.578,0.255))*vec2(153.0,86.0))
  c=mix(c,#142e35,flock)
  let grain=0.87+0.24*n.value2(p*vec2(1240.0,720.0))
  return c*grain
}
fn insideLabel(p:vec2)->bool{return min(p.x,p.y)>=0.0&&max(p.x,p.y)<=1.0}
fn character(p:vec2,i:i32)->f32 {
  if !insideLabel(p){return 0.0}
  return label_mask("山|海|暮|云|归|雁",i,p,lod)
}
fn typeface(p:vec2)->f32 {
  let q=(p-vec2(0.082,0.208))/vec2(0.126,0.221)
  let first=character(q,2*edition)
  let second=character(q-vec2(1.10,0.0),2*edition+1)
  let uv=(p-vec2(0.082,0.472))/vec2(0.265,0.026)
  if !insideLabel(uv){return max(first,second)}
  let caption=label_mask("M O U N T A I N   &   S E A|E V E N I N G   C L O U D|W I L D   G E E S E",edition,uv,lod)
  return max(max(first,second),caption)
}
material Print {
  surface(f){
    let p=vec2(1.0-f.uv.x,f.uv.y)
    var c=landscape(p)
    if ink {
      c=mix(c,#0c2c35,typeface(p))
      let q=(p-vec2(0.359,0.204))/vec2(0.026,0.046)
      let inside=1.0-smoothstep(0.48,0.5,max(abs(q.x-0.5),abs(q.y-0.5)))
      let seal=label_mask("壹|贰|叁",edition,q*1.4-vec2(0.2),lod)
      c=mix(c,mix(#b1301f,#fff7e2,seal),inside)
    }
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:c}
  }
}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04}}
}
world {
  place s.Panel with Print at transform(vec3(0.0,0.0,4.004),yaw(180deg),vec3(10.666667,6.0,1.0))
}
sky(_d){return vec3(0.0)}
on view(_a){
  ink=printed;edition=title;lod=if soft {2.5} else {0.0}
  if direct {
    camera{eye:vec3(0.0,0.0,-1.996),look:vec3(0.0,0.0,5.0),fov:0.927295218}
  }else{
    camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
    draw s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))
  }
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}
