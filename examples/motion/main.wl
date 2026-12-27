use j from "controls.wl"
use surf from "std/finish"
use form from "std/form"
use studio from "../shared/studio.wl"
use noise from "std/noise"
program "Mira / Motion studies" {tick_rate:60hz,frame_ms:16.6,triangles:750000}
state pose:[vec3;j.JOINT_COUNT]=[vec3(0.0);j.JOINT_COUNT]
state shape:[f32;j.SHAPE_COUNT]=[0.0;j.SHAPE_COUNT]
mesh Performer from "performer.wlrig" pose pose morph shape
state phase:f32=0.0
state mode:i32=0
state playing:bool=true
state drag:bool=false
state turn:f32=-0.21
state pitch:f32=0.046
state zoom:f32=1.0
state waving:f32=1.0
state running:f32=0.0
state dip:f32=0.0
state lift:f32=0.0
state view:i32=0
state rate:f32=1.0
on key "KeyS" down {rate=if rate>0.7{0.35}else{1.0}}
state swatch:i32=0
uniform dye:vec3=#f3481c
uniform polymer:bool=false
on key "Space" down{playing=!playing}
on key "Digit1" down{mode=0;playing=true}
on key "Digit2" down{mode=1;playing=true}
on key "Digit3" down{mode=2;playing=true}
on key "Digit4" down{mode=3;playing=true}
on key "KeyB" down{view=0;zoom=1.0;turn=0.115;pitch=0.035}
on key "KeyF" down{view=1;zoom=0.245;turn=0.19;pitch=0.01}
on key "KeyC" down{swatch=(swatch+1)%3}
on pointer down(_p,_b){drag=true}
on pointer up(_p,_b){drag=false}
on pointer move(_p,d){if drag{turn-=d.x*4.1;pitch=clamp(pitch+d.y*2.7,-0.71,1.1)}}
on pointer wheel(d){zoom=clamp(zoom*exp(d*0.10),0.15,1.65)}
fn weight(x:f32,want:i32,dt:f32)->f32{return mix(x,if mode==want{1.0}else{0.0},min(dt*6.0,1.0))}
on tick(dt){
 if !playing{return}
 phase+=dt*rate
 waving=weight(waving,0,dt)
 running=weight(running,1,dt)
 dip=weight(dip,2,dt)
 let t=phase
 let wave=waving*(1.0-smoothstep(0.53,0.964,-cos(t*1.27)))
 let cycle=t*7.58
 let stride=sin(cycle)*running
 let swing=cos(cycle)*running
 let bend=dip*(0.5-0.5*cos(t*2.79))
 let breathe=sin(2.4*t)
 lift=running*(0.03-0.037*sin(2.0*cycle))-0.84*(1.0-cos(0.81*bend))
 pose[j.JOINT_HIPS]=vec3(0.055*running,0.106*stride,0.009*breathe)
 pose[j.JOINT_SPINE_1]=vec3(0.21*bend+0.055*running-0.014*breathe,-0.108*stride,0.0)
 pose[j.JOINT_SPINE_3]=vec3(0.15*bend+0.05*running-0.008*breathe,-0.13*stride+0.10*wave,-0.049*wave)
 pose[j.JOINT_NECK]=vec3(-0.18*bend-0.081*running,0.0,0.0)
 pose[j.JOINT_HEAD]=vec3(0.051*sin(t*2.17)-0.16*bend-0.08*running,-0.1*wave+0.126*sin(t*1.735),0.043*sin(t*2.0)+0.117*wave)
 pose[j.JOINT_RIGHT_LEG]=vec3(-0.81*bend-0.19*running-0.604*stride,0.0,-0.049*running)
 pose[j.JOINT_LEFT_LEG]=vec3(-0.81*bend-0.19*running+0.604*stride,0.0,0.049*running)
 let rfold=running*(0.15+1.38*saturate(0.45-0.55*sin(cycle+1.01)))
 let lfold=running*(0.15+1.38*saturate(0.45+0.55*sin(cycle+1.01)))
 pose[j.JOINT_RIGHT_KNEE]=vec3(1.62*bend+rfold,0.0,0.0)
 pose[j.JOINT_LEFT_KNEE]=vec3(1.62*bend+lfold,0.0,0.0)
 pose[j.JOINT_RIGHT_FOOT]=vec3(-0.81*bend+0.26*swing-0.18*rfold,0.0,0.0)
 pose[j.JOINT_LEFT_FOOT]=vec3(-0.81*bend-0.26*swing-0.18*lfold,0.0,0.0)
 // Share arm elevation with the clavicle. Keep the elbow below the shoulder.
 pose[j.JOINT_RIGHT_SHOULDER]=vec3(0.0,0.092*wave,-0.14*wave)
 pose[j.JOINT_LEFT_SHOULDER]=vec3(0.0,-0.08*bend,0.04*bend)
 pose[j.JOINT_RIGHT_ARM]=mix(vec3(0.15+0.55*stride-1.30*bend, 0.05+0.46*running+0.50*bend,0.49-0.08*bend),vec3(-0.38,0.08,-0.30+0.061*sin(t*6.2)),wave)
 pose[j.JOINT_LEFT_ARM]=vec3(0.15-0.55*stride-1.30*bend,-0.05-0.46*running-0.50*bend,-0.398+0.06*bend)
 let fore=0.25+1.14*running+0.54*bend
 pose[j.JOINT_RIGHT_ELBOW]=mix(vec3(-fore,0.0,0.10),vec3(-0.235,0.32,-1.76+0.22*sin(t*6.2)),wave)
 pose[j.JOINT_LEFT_ELBOW]=vec3(-fore,0.0,-0.10)
 pose[j.JOINT_RIGHT_HAND]=vec3(-0.03,-0.36*wave,0.06+wave*0.27*sin(t*6.2-0.63))
 for finger in 0..4{
  let curl=(1.0-wave)*(0.18+0.53*running+0.045*f32(finger))
  pose[j.JOINT_RIGHT_HAND_INDEX_1+finger*4]=vec3(-curl,0.08,-0.08)
  pose[j.JOINT_LEFT_HAND_INDEX_1+finger*4]=vec3(-0.23-0.56*running,-0.08,0.08)
 }
 shape[j.SHAPE_BLINK]=1.0-smoothstep(0.018,0.104,abs((t+1.3)%3.14-1.57))
 shape[j.SHAPE_SMILE]=0.18+0.72*wave+0.074*breathe
}
fn face(f:Fragment)->Surface{
 let p=f.local
 let q=vec2(abs(p.x),p.y)
 if f.uv.x>5.5{
  let t=f.uv.y
  let r=p.y-0.019*smoothstep(0.124,0.208,p.z)
  var c=if r<0.033{#282726}else{#f5f2e8}
  let side=p.y+0.32*p.z
  if side>0.070 && side<0.083 && r>0.036{c=dye}
  if r>0.087 && t<0.59{c=#252631}
  if t>0.34 && t<0.61 && fract(t*21.0)>0.555 && r>0.099{c=#eeeae5}
  return surf.molded(p,f.normal,f.pixelSpan,c,0.52,0.002,0.2)
 }
 if f.uv.x>4.5{return Surface{normal:f.normal,albedo:#dd9950,metal:0.93,rough:0.19}}
 if f.uv.x>2.5{
  let h=f.uv.y
  let groove=sin(65.0*h+3.0*p.y)*sin(113.0*h)*(0.9-smoothstep(0.00034,0.002,f.pixelSpan))
  return Surface{normal:f.normal,albedo:#21191b*(1.0+0.19*groove),rough:0.49+groove*0.11,sheen:0.26,ior:1.32}
 }
 if f.uv.x>1.5{return Surface{normal:f.normal,albedo:#87342c,rough:0.5}}
 if f.uv.x>0.5{
   let rel=(q-vec2(0.031,1.6556))*1000.0
   let radius=length(rel)
   let ring=mix(#64402a,#130f15,smoothstep(4.2,5.6,radius))
   let c0=mix(mix(ring,#100e15,1.0-smoothstep(2.54,3.14,radius)),#e1cfc3,smoothstep(5.32,5.97,radius))
   let c=mix(c0,#ffffff,1.0-smoothstep(0.27,0.88,length(rel-vec2(1.6,1.25))))
   return Surface{normal:f.normal,albedo:c,rough:0.22,clearcoat:0.92,coat_rough:0.127}
 }
 let brow=1.0-smoothstep(0.001,0.0033,abs(q.y-(1.673+0.004*sin((q.x-0.014)*92.0))))
 let mask=smoothstep(0.009,0.021,q.x)*(1.0-smoothstep(0.042,0.059,q.x))*step(0.097,p.z)
 let cheek=1.0-smoothstep(0.0,0.035,length((q-vec2(0.046,1.625))*vec2(1.0,1.4)))
 var c=mix(#c77e5c,#cc5252,cheek*0.35)
 if q.x>0.45{c=#b77854}
 c=mix(c,#922b2a,saturate(f.uv.y*0.77))
 c=mix(c,#382122,brow*mask*0.92)
 let lash=1.0-smoothstep(0.0003,0.00175,abs(q.y-(1.659-0.004*pow(abs(q.x-0.031)*63.0,2.0))))
 c=mix(c,#271519,lash*mask*0.84)
 return surf.diffuseLayer(p,f.normal,f.pixelSpan,c,0.53,vec3(0.385,0.146,0.084),0.00075)
}
material Look{
 surface(f){
  let p=f.local
  let x=abs(p.x)
  let y=p.y
  let front=step(0.0,p.z)
  if polymer{return surf.molded(p,f.normal,f.pixelSpan,dye,0.263,0.003,0.24)}
  if (y>1.473+smoothstep(0.048,0.101,x)*0.055 && x<0.104) || x>0.513 || f.uv.x>0.5{return face(f)}
  let uv=vec2(p.x+p.z*0.48,y+0.16*p.z)
  let arm=x>0.199 && y>1.014
  let cut=if arm{0.58*x+0.014*sin(16.0*p.z)}else{y}
  var colour=#20232b
  if y<0.143{
   colour=if y<0.039{#23262a}else{#ece5ce}
   if y<0.022{colour=dye}
   if abs(y-0.087+0.18*p.z)<0.009{colour=dye}
   return surf.molded(p,f.normal,f.pixelSpan,colour,0.53,0.003,0.27)
  }
  if y>0.996{
   colour=dye
   let v=y-1.276-0.40*x
   if (arm && x>0.276) || (!arm && v>0.0 && v<0.040){colour=#f4efdb}
   if arm && x>0.459{colour=#171d21}
   if arm && abs(x-0.435)<0.009{colour=dye}
   if arm && abs(x-0.411)<0.004{colour=#181c22}
   if y>1.458+0.059*smoothstep(0.044,0.094,x)&& x<0.102{colour=#171b20}
   if x<0.005 && front>0.5{colour=#15171a}
   if x<0.0016 && front>0.5{colour=#bbc1bb}
   if y<1.036{colour=#15161a}
   if abs(y-1.026)<0.003{colour=#ebe3c5}
   if x<0.102 && p.x>0.046 && abs(y-1.376)<0.006 && front>0.5{colour=#191d24}
  }else{
   let out=0.185+0.011*sin(y*6.0)
   if abs(x-out)<0.011 && y<0.953{colour=dye}
   if y<0.205{colour=#111317}
   if abs(y-0.184)<0.005{colour=#e9e3d3}
  }
  let shade=0.86+0.12*smoothstep(-0.93,0.64,f.normal.y)+0.013*sin(96.0*cut+27.0*p.z)
  return surf.textile(uv,f.normal,f.pixelSpan,colour*shade,0.00153,0.58)
 }
}
mesh Stage{form.rod(vec3(0.0,-0.07,0.0),vec3(0.0,-0.003,0.0),1.1,1.1,144)}
material Base{
 surface(f){
  let r=length(f.local.xz)
  let ring=1.0-smoothstep(0.001,0.003,abs(r-0.91))
  let c=mix(#979c95,#faffed,ring)
  return Surface{normal:f.normal,albedo:c*(0.64+0.36*smoothstep(0.02,0.47,r)),rough:0.72}
 }
}
sky(d,lighting){
 if lighting{return studio.backdrop(d,true)}
 return mix(#e3e5db,#8ea4ac,saturate(0.32+d.y*1.61))
}
on view(a){
 dye=if swatch==1{#2657bc}else{if swatch==2{#ffad36}else{#ce3b23}}
 polymer=swatch==2
 let z=zoom*max(1.0,606.0/hud_size().x)
 let aim=vec3(0.0,mix(1.62+lift,0.933,smoothstep(0.245,1.0,zoom)),0.0)
 let dir=vec3(sin(turn)*cos(pitch),sin(pitch),cos(turn)*cos(pitch))
 camera{eye:aim+dir*(4.18*z),look:aim,near:0.025,range:26.0,fov:32deg}
 sun{dir:normalize(vec3(-0.53,0.83,0.72)),color:vec3(1.08,0.977,0.86),ambient:0.41,shadow_range:4.4}
 light{at:vec3(0.98,2.31,-1.23),color:#efffff*4.6,radius:4.6,size:0.66}
 light{at:vec3(-0.78,1.94,1.16),color:#ffefe3*0.55,radius:3.1,size:0.82}
 grade{exposure:1.0,bloom:0.027,vignette:0.20}
 draw Stage with Base at transform(vec3(0.0),NO_ROTATION,vec3(1.0))
 draw Performer with Look at transform(vec3(0.0,lift,0.0),NO_ROTATION,vec3(1.0))
}
