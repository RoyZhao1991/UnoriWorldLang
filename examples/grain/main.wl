// One sweep, one material, three charts. Coordinates and radii in metres.
use form from "std/form"
use finish from "std/finish"
use studio from "../shared/studio.wl"
program "Grain   /   纹理坐标" { frame_ms:16.6, lod_px:0.38 }
mesh Loop {
  form.loopTube(vec3(0.0),vec3(0.94,0.0,0.0),vec3(0.0,0.62,0.0),0.183,0.00028)
}
state pattern:i32=0
state twist:f32=0.0
state turn:f32=0.0
state dragging:bool=false
state tilt:f32=0.29
state zoom:f32=3.6
uniform direction:f32=0.0
uniform grainAngle:f32=0.0
material Coil {
  surface(f){
    let period=vec2(4.955,TAU*0.183)
    let st=f.uv*period
    let phase=finish.winding(f.uv,period,0.047,direction+f.tint.w)
    let thread=0.5+0.5*cos(phase*TAU)
    let stripe=smoothstep(0.49,0.93,thread)*(1.0-smoothstep(0.009,0.023,f.pixelSpan))
    var metal=Surface{normal:f.normal,albedo:f.tint.xyz,metal:0.92,rough:0.28}
    metal.albedo=mix(metal.albedo,#180f09,0.88*stripe)
    metal.height=-0.00032*stripe
    metal.grain=finish.axes(st,grainAngle).x
    metal.anisotropy=0.89
    return metal
  }
}
world {
  for j in 0..3 {
    place Loop with Coil at translate(vec3(0.0,0.0,0.51*f32(1-j))) tint vec4(#ecb879,f32(j)*PI/4.0)
  }
}
on key "Digit1" down {pattern=0}
on key "Digit2" down {pattern=1}
on key "Digit3" down {pattern=2}
on key "KeyG" down {twist+=PI/4.0}
on pointer down(_p,_b){dragging=true}
on pointer up(_p,_b){dragging=false}
on pointer move(_p,d){if dragging {turn-=d.x*4.0;tilt=clamp(tilt+d.y*3.0,-1.52,1.52)}}
on pointer wheel(d){zoom=clamp(zoom*exp(d*0.12),0.97,9.0)}
sky(d,lighting){return studio.backdrop(d,lighting)}
on view(_a) {
  let s=hud_size()
  direction=f32(pattern)*PI/4.0
  grainAngle=twist
  let p=vec3(sin(turn+0.58)*cos(tilt),sin(tilt),cos(turn+0.58)*cos(tilt))
  camera {eye:p*zoom*max(1.0,1150.0/s.x),look:vec3(0.0),near:0.025,fov:39deg}
  grade {bloom:0.035,vignette:0.44,exposure:1.06}
  sun {dir:vec3(-0.56,0.69,0.84),color:vec3(0.61),ambient:0.83,shadow_range:6.0}
  light {at:vec3(2.15,0.35,-0.35),color:#5bafff*4.4,radius:4.6,size:0.76}
  text(vec2(38.0,36.0),13.0,vec4(#dfaf75,1.0),LEFT,"M A T E R I A L S    /    01")
  text(vec2(36.0,60.0),31.0,vec4(#f3eee5,1.0),LEFT,"同形异纹")
  text(vec2(38.0,659.0),16.0,vec4(#f3eee5,1.0),LEFT,"1 – 3  转动纹理     G  转动高光")
  if s.x>760.0 {text(vec2(s.x-38.0,659.0),15.0,vec4(#c7c5be,1.0),RIGHT,"拖动环视     滚轮缩放")}
}
