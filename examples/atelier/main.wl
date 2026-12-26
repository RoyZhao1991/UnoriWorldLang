use studio from "../shared/studio.wl"
use space from "std/space"
use gt from "./gt.wl"
program "SABLE   /   Atelier" { frame_ms:16.6,lod_px:0.44 }
uniform lifted:f32=0.0
mesh Floor {
  vert(vec3(-48.0,0.0,48.0));vert(vec3(48.0,0.0,48.0))
  vert(vec3(48.0,0.0,-48.0));vert(vec3(-48.0,0.0,-48.0))
  quad(0,1,2,3)
}
material Slate {
  surface(f){
    let q=abs(f.world.xz)
    let shade=gt.contactAt(f.world.xz,lifted)
    let fade=1.0-smoothstep(2.62,9.4,length(q))
    return Surface{normal:f.normal,albedo:#383940*fade,rough:0.488,ao:shade*fade,mirror:0.31*shade*fade,glow:#0f1117*(1.0-fade)}
  }
}
world {
  place Floor with Slate at translate(vec3(0.0))
}
const FINISH:[vec3;5]=[#d33d19,#c3c8cf,#16447b,#1d4641,#efad33]
state color:i32=1
state hud:bool=true
state axes:bool=false
state split:bool=false
state travel:f32=0.0
state spin:bool=false
state angle:f32=2.3
state height:f32=0.23
state zoom:f32=6.16
state focus:vec3=vec3(0.0,0.63,0.0)
state drag:bool=false
on pointer down(_p,_b){ drag=true;spin=false }
on pointer up(_p,_b){ drag=false }
on pointer move(_p,d){ if drag { angle-=d.x*3.5; height=clamp(height+d.y*2.66,0.025,1.50) } }
on pointer wheel(d){ zoom=clamp(zoom*exp(d*0.12),0.67,11.0) }
on tick(dt){
  if spin {angle=(angle+dt*0.29)%TAU}
  travel=saturate(travel+dt*(if split {0.85} else {-0.85}))
}
on key "KeyE" down {split=!split}
on key "Space" down {spin=!spin}
on key "KeyC" down {color=(color+1)%5}
on key "KeyG" down {axes=!axes}
on key "KeyH" down {hud=!hud}
fn viewAt(center:vec3,turn:f32,tilt:f32,d:f32){
  focus=center;angle=turn;height=tilt;zoom=d;spin=false
}
on key "Digit1" down { viewAt(vec3(0.0,0.63,0.0),2.44,0.23,6.35) }
on key "Digit2" down { viewAt(vec3(0.0,0.63,0.0),1.57,0.08,6.20) }
on key "Digit3" down { viewAt(vec3(0.0,0.63,0.0),0.834,0.20,6.54) }
on key "Digit4" down { viewAt(vec3(0.0,0.63,0.0),3.14159,0.10,5.22) }
on key "Digit5" down { viewAt(vec3(0.0,0.63,0.0),0.01,0.08,5.51) }
on key "Digit6" down { viewAt(vec3(0.0,0.63,0.0),1.16,1.35,6.38) }
on key "Digit7" down {viewAt(vec3(0.58,0.652,2.23),0.31,0.147,1.06)}
on key "Digit8" down {viewAt(vec3(0.0,0.633,1.897),0.01,0.095,2.938)}
on key "Digit9" down {viewAt(vec3(0.921,0.425,-1.361),1.871,0.162,1.89)}
sky(d,lighting){return studio.backdrop(d,lighting)}
on view(a){
  let orbit=vec3(sin(angle)*cos(height),sin(height),cos(angle)*cos(height))
  let size=hud_size()
  let fit=max(1.0,1112.0/size.x)
  let e=smoothstep(0.0,1.0,travel)
  lifted=e
  mount gt.Coupe(FINISH[color],e)
  let aim=focus+vec3(0.0,0.35*e,0.0)
  camera {eye:aim+orbit*((zoom+1.96*e)*fit),look:aim,near:0.04,fov:32deg,range:90.0}
  sun {dir:normalize(vec3(-0.52,0.84,0.26)),color:vec3(0.51),ambient:0.76,shadow_range:7.5}
  reflection {height:0.0}
  grade {bloom:0.055,vignette:0.38,exposure:1.06}
  if axes {space.axes(translate(vec3(0.0)),2.8);space.grid(translate(vec3(0.0)),0.5,6)}
  if hud {
    let ink=vec4(0.97,0.96,0.93,1.0)
    let dim=vec4(0.78,0.79,0.83,1.0)
    let x=size.x-38.0
    text(vec2(36.0,31.0),12.0,dim,LEFT,"U N O R I    /    A T E L I E R")
    text(vec2(34.0,52.0),35.0,ink,LEFT,"SABLE  GT")
    if size.x>550.0 {
      text(vec2(x,31.0),12.0,dim,RIGHT,"C O A C H W O R K    0 1")
      text(vec2(x,54.0),15.0,ink,RIGHT,"2,730 mm    /    轴距")
    }
    for i in 0..5 {
      let p=vec2(43.0+f32(i)*24.0,674.0)
      if i==color {circle(p,10.0,ink);circle(p,8.5,vec4(0.03,0.03,0.04,1.0))}
      circle(p,6.6,vec4(FINISH[i],1.0))
    }
    text(vec2(164.0,666.0),14.0,ink,LEFT,"C   车漆      E   拆解与组装")
    if size.x>874.0 {
      text(vec2(x,666.0),14.0,ink,RIGHT,"拖动环视     滚轮缩放      1–9   视角      空格   旋转      G   坐标      H   隐藏")
    } else {text(vec2(36.0,629.0),13.0,ink,LEFT,"拖动环视    1–9  视角    空格  旋转    G  坐标    H  隐藏")}
  }
}
