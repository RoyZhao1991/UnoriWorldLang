use r from "std/response"
use m from "std/matter"
use motion from "std/motion"
use shapes from "../../../shared/shapes.wl"
program "物质图谱   /   Unori Matter" {tick_rate:60hz,frame_ms:16.6,triangles:90000,lod_px:0.38}
const R:f32=0.13
const UP:vec3=vec3(0.0,1.0,0.0)
mesh Sample {shapes.ball(vec3(0.0),R,144,0.0,0.0)}
mesh Pedestal {shapes.cylinder(vec3(0.0,-0.155,0.0),0.174,0.174,0.025,288)}
mesh Stripe {shapes.cylinder(vec3(0.0,-0.149,0.0),0.17465,0.17465,0.00132,288)}
mesh Base {shapes.cylinder(vec3(0.0,-0.165,0.0),0.163,0.163,0.01,160)}
mesh Floor {shapes.box(vec3(0.0,-0.19,0.0),vec3(8.0,0.025,8.0),NO_ROTATION)}
material Lip {surface(f){return Surface{albedo:#bca884,normal:f.normal,metal:0.77,rough:0.39}}}
material Slate {
 surface(f){
   let r=length(f.local.xz)
   let shadow=smoothstep(0.007,0.128,r)
   let tick=pow(abs(sin(90.0*atan2(f.local.x,f.local.z))),11.0)*smoothstep(0.158,0.161,r)
   let ring=1.0-smoothstep(0.0002,0.0007,abs(r-0.152))
   return Surface{albedo:#343637*(1.0+0.75*ring+tick),normal:f.normal,metal:0.32,rough:0.53,ao:0.16+0.84*shadow}
 }
}
material Ground {
 surface(f){
   let radius=length(f.local.xz)
   let fade=smoothstep(0.14,0.38,radius)
   return Surface{albedo:vec3(0.0),normal:f.normal,unlit:true,glow:mix(vec3(0.016,0.018,0.022),vec3(0.05,0.054,0.06),smoothstep(0.15,1.4,radius))*(0.12+0.88*fade)}
 }
}
input isolate:i32=0
input pauseCalibration:bool=false
uniform marker:f32=0.0
material Stencil {surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(marker),unlit:true}}}
input original:bool=false
input heating:f32=0.0
input compression:f32=0.0
input initial:f32=18.0
input heatLaw:vec4=vec4(1000.0,1.0,0.0,0.0)
input loadLaw:vec4=vec4(10000.0,40.0,20.0,8.0)
input fireLaw:vec4=vec4(0.0)
input opticLaw:vec4=vec4(0.0,0.0,1000.0,1000.0)
input responseReset:i32=0
input experiment:bool=false
output conditions:vec4=vec4(0.0)
output integrity:vec4=vec4(0.0)
state revisionT:i32= -1
state cell:r.State=r.State{kg:1.0,joules:0.0}
state crushed:f32=0.0
state shape:vec3=vec3(1.0)
uniform status:vec4=vec4(0.0)
uniform isWater:bool=false
uniform showResponse:bool=false
input isMedium:bool=false
input rotating:bool=false
input rain:f32=0.0
input rate:f32=0.0
input ratio:f32=0.0
input follow:bool=true
input impact:i32=0
input revision:i32=0
input lightingAngle:f32=0.0
input zoom:f32=1.0
input resetView:i32=0
input custom:vec4=vec4(750.0,0.5,0.35,0.1)
output moisture:vec4=vec4(0.0)
output secondState:vec4=vec4(0.0)
output properties:vec4=vec4(0.0)
output mass:f32=0.0
output height:f32=0.0
output offset:f32=0.0
output impacts:i32=0
state age:vec4=vec4(0.0)
state ageB:vec4=vec4(0.0)
state body:motion.Body=motion.REST
state active:bool=false
state prev:i32=0
state prevView:i32=0
state last:i32=0
state angle:f32=0.26
state tilt:f32=0.0
state viewDist:f32=1.0
state held:bool=false
uniform weight:f32=0.0
input abase:vec4=vec4(0.913098652,0.508881321,0.327778098,1.000000000)
uniform uabase:vec4=vec4(0.0)
input aopt:vec4=vec4(0.260000000,1.000000000,1.480000000,0.001000000)
uniform uaopt:vec4=vec4(0.0)
input alobe:vec4=vec4(0.000000000,0.000000000,0.000000000,0.000000000)
uniform ualobe:vec4=vec4(0.0)
input afinish:vec4=vec4(0.000000000,0.220000000,0.042000000,0.000000000)
uniform uafinish:vec4=vec4(0.0)
input aoxide:vec4=vec4(0.039546235,0.205078736,0.138431615,0.600000000)
uniform uaoxide:vec4=vec4(0.0)
input abulk:vec4=vec4(8960.000000000,0.330000000,0.360000000,0.070000000)
uniform uabulk:vec4=vec4(0.0)
input adamage:vec4=vec4(0.000000000,0.000000000,0.000000000,0.000000000)
uniform uadamage:vec4=vec4(0.0)
input aliquid:vec4=vec4(0.000000000,0.000000000,0.000000000,0.000000000)
uniform ualiquid:vec4=vec4(0.0)
fn primary()->m.Profile{return m.Profile{base:abase,opt:aopt,lobe:alobe,finish:afinish,oxide:aoxide,bulk:abulk,damage:adamage,liquid:aliquid}}
fn top()->m.Profile{return m.Profile{base:uabase,opt:uaopt,lobe:ualobe,finish:uafinish,oxide:uaoxide,bulk:uabulk,damage:uadamage,liquid:ualiquid}}
input bbase:vec4=vec4(0.577580440,0.291770650,0.097587347,7.000000000)
uniform ubbase:vec4=vec4(0.0)
input bopt:vec4=vec4(0.740000000,0.000000000,1.480000000,0.066000000)
uniform ubopt:vec4=vec4(0.0)
input blobe:vec4=vec4(-0.220000000,0.000000000,0.000000000,0.000000000)
uniform ublobe:vec4=vec4(0.0)
input bfinish:vec4=vec4(0.000000000,0.220000000,0.042000000,0.000000000)
uniform ubfinish:vec4=vec4(0.0)
input boxide:vec4=vec4(0.412542613,0.386429434,0.332451536,0.360000000)
uniform uboxide:vec4=vec4(0.0)
input bbulk:vec4=vec4(520.000000000,0.490000000,0.280000000,0.150000000)
uniform ubbulk:vec4=vec4(0.0)
input bdamage:vec4=vec4(0.000000000,0.000000000,0.000000000,0.000000000)
uniform ubdamage:vec4=vec4(0.0)
input bliquid:vec4=vec4(0.000000000,0.000000000,0.460000000,0.000000000)
uniform ubliquid:vec4=vec4(0.0)
fn secondary()->m.Profile{return m.Profile{base:bbase,opt:bopt,lobe:blobe,finish:bfinish,oxide:boxide,bulk:bbulk,damage:bdamage,liquid:bliquid}}
fn other()->m.Profile{return m.Profile{base:ubbase,opt:ubopt,lobe:ublobe,finish:ubfinish,oxide:uboxide,bulk:ubbulk,damage:ubdamage,liquid:ubliquid}}
material Solid {
 surface(f){
   let a=m.shade(f,top())
   if showResponse{return r.project(f,a,status)}
   if weight<=0.0{return a}
   return m.blendLayers(a,m.shade(f,other()),weight)
 }
}
material Optical medium {
 surface(f){
  let a=m.transmit(f,top())
  if showResponse{return r.projectMedium(f,a,status,isWater)}
  return a
 }
}
sky(d,lighting){
 if !lighting{
   let falloff=1.0-smoothstep(-0.04,0.29,d.y)
   return mix(vec3(0.011,0.014,0.018),vec3(0.05,0.054,0.06),falloff)
 }
 let left=smoothstep(0.77,0.89,dot(d,normalize(vec3(-0.96,0.73,0.46))))*(1.0-smoothstep(0.125,0.18,abs(d.y-0.52)))
 let right=smoothstep(0.8,0.96,dot(d,normalize(vec3(0.79,0.45,-0.83))))
 let edge=smoothstep(0.78,0.99,dot(d,normalize(vec3(0.07,0.6,-0.82))))
 let panel=smoothstep(0.57,0.72,d.z)*(1.0-smoothstep(0.056,0.088,abs(d.x-0.63)))
 return vec3(0.041,0.044,0.052)+vec3(0.16,0.17,0.2)*saturate(d.y)+vec3(4.9,4.55,4.1)*left+vec3(2.66,3.16,3.67)*right+vec3(1.6)*panel+vec3(1.92)*edge
}
on pointer down(_p,_b){held=true}
on pointer up(_p,_b){held=false}
on pointer move(_p,d){if held{angle+=d.x*2.7;tilt=clamp(tilt-d.y*2.4,-1.5,1.5)}}
on pointer wheel(d){viewDist=clamp(viewDist*exp(d*0.1),0.57,1.36)}
on tick(dt){
 if pauseCalibration{return}
 if prevView!=resetView{angle=0.26;tilt=0.0;viewDist=1.0;prevView=resetView;body=motion.REST;impacts=0;active=false}
 if rotating && !held{angle+=dt*0.39}
 if prev!=revision{
   age=vec4(0.0);ageB=vec4(0.0);prev=revision
   active=false;body=motion.REST;impacts=0
 }
 let a=primary()
 let b=secondary()
 age=m.advance(a,age,if isMedium{0.0}else{rain},rate,dt)
 ageB=m.advance(b,ageB,rain,rate,dt)
 let changed=m.exposed(a,if original{vec4(0.0)}else{age})
 let changedB=m.exposed(b,ageB)
 secondState=vec4(changedB.liquid.xy,changedB.damage.y,changedB.damage.x)
 moisture=vec4(changed.liquid.xy,changed.damage.y,changed.damage.x)
 properties=if follow{mix(m.mechanics(changed),m.mechanics(m.exposed(b,ageB)),ratio)}else{custom}
 let law=m.Law{heat:heatLaw,load:loadLaw,fire:fireLaw,optics:opticLaw}
 if revisionT!=responseReset{
   cell=r.sample(law,initial,1.0,0.0);crushed=0.0;revisionT=responseReset
 }
 let pressure=loadLaw.z*compression
 let applied=pressure+0.101325
 let was=r.phase(law,cell,applied)
 shape=vec3(1.0)
 if experiment && !original && ratio==0.0{
   let watts=if heating<0.0 && was.celsius> -55.0{ -210.0*heatLaw.x}else{if heating>0.0 && was.celsius<1830.0{175.0*heatLaw.x}else{0.0}}
   let flux=if heating==0.0{0.0}else{watts}
   if heating!=0.0{cell=r.react(law,cell,18.0,if heating>0.0{1.0}else{0.0},flux,0.0,0.0,dt)}
   let stateNow=r.phase(law,cell,applied)
   let retention=max(0.03,(1.0-cell.consumed*0.9)*(1.0-0.98*stateNow.liquid))
   let overload=max(0.0,compression/retention-1.0)
   crushed=saturate(crushed+dt*overload*(1.0-stateNow.liquid)*0.72)
   let strain=r.strain(law,stateNow,pressure)
   let flat=clamp(1.0+strain-crushed*0.34-stateNow.liquid*0.47-0.16*cell.consumed,0.38,1.16)
   let radial=clamp(1.0/sqrt(flat),0.94,1.35)
   shape=vec3(radial,flat,radial)
   conditions=vec4(stateNow.celsius,stateNow.liquid,cell.consumed,crushed)
   integrity=vec4(pressure,strain,retention,r.remaining(cell))
   if follow{properties=vec4(properties.x*integrity.w,properties.y*(1.0-0.61*stateNow.liquid),properties.z*retention,properties.w)}
 }
 let ref=motion.sphere(vec3(0.0),R,properties.x)
 mass=ref.mass
 if impact!=last{
   last=impact
   impacts=0
   body=ref
   body.pos=vec3(-0.036,0.098,0.0)
   body.velocity=vec3(min(0.38,1.27/mass),0.0,0.0)
   active=true
 }
 if active{
   // Slow-motion playback of the same SI step for each material.
   let d=dt*0.24
   body.mass=ref.mass;body.inertia=ref.inertia
   body=motion.integrate(body,motion.Impulse{},vec3(0.0,-9.81,0.0)-properties.w*body.velocity,d)
   if body.pos.y<0.0{
     var speed= -body.velocity.y*properties.z
     if speed<0.052{speed=0.0}
     if body.velocity.y< -0.08{impacts+=1}
     let slide=max(0.0,body.velocity.x-properties.y*(speed-body.velocity.y))
     body.pos=vec3(clamp(body.pos.x,-0.11,0.11),0.0,0.0)
     body.velocity=vec3(slide,speed,0.0)
     if speed==0.0 && (slide<0.001||body.pos.x>=0.11){active=false}
   }
 }
 height=body.pos.y
 offset=body.pos.x
}
on view(_a){
 let bnow=m.exposed(secondary(),ageB)
 let anow=m.exposed(primary(),if original{vec4(0.0)}else{age})
 uabase=anow.base
 uaopt=anow.opt
 ualobe=anow.lobe
 uafinish=anow.finish
 uaoxide=anow.oxide
 uabulk=anow.bulk
 uadamage=anow.damage
 ualiquid=anow.liquid
 ubbase=bnow.base
 ubopt=bnow.opt
 ublobe=bnow.lobe
 ubfinish=bnow.finish
 uboxide=bnow.oxide
 ubbulk=bnow.bulk
 ubdamage=bnow.damage
 ubliquid=bnow.liquid
 weight=ratio
 showResponse=experiment && !original && ratio==0.0
 isWater=opticLaw.y<0.0
 status=conditions
 let look=vec3(0.0,-0.021,0.0)
 let lamp=yaw(lightingAngle)
 let eye=look+vec3(0.0,0.108,0.638)*viewDist*zoom
 camera{eye:eye,look:look,near:0.012,range:20.0,fov:46deg}
 sun{dir:lamp*normalize(vec3(-0.72,0.83,0.61)),color:vec3(0.88,0.81,0.74),ambient:1.0,shadow_range:1.6,source_angle:6deg}
 grade{bloom:0.037,vignette:0.23,exposure:0.87,saturation:1.01}
 light{at:lamp*vec3(-0.37,0.49,0.31),color:vec3(0.44,0.425,0.41),radius:1.3,size:0.21}
 light{at:lamp*vec3(0.28,0.21,-0.34),color:vec3(0.21,0.29,0.42),radius:1.2,size:0.15}
 draw Floor with Ground at translate(vec3(0.0))
 draw Pedestal with Slate at translate(vec3(0.0))
 draw Base with Slate at translate(vec3(0.0))
 draw Stripe with Lip at translate(vec3(0.0))
 let pose=Transform{pos:body.pos+UP*((shape.y-1.0)*R),scale:shape,rot:yaw(angle)*axis_angle(vec3(1.0,0.0,0.0),if experiment{0.0}else{tilt})}
 marker=if isolate>0{4.0}else{0.0}
 if isolate!=0{draw Sample with Stencil at pose}
 else if isMedium{draw Sample with Optical at pose}
 else{draw Sample with Solid at pose}
}
