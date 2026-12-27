// Environmental inputs at the boundary between the application and the library.
use n from "std/noise"
use r from "std/response"
use m from "std/matter"
pub material Fluid from "水"
pub material Fuel from "松木"
pub material Vessel from "碳钢"
material Metal from "铜"
pub material Wax from "蜡"
pub state wick:r.State=r.State{joules:0.0,kg:0.015}
pub state melt:f32=0.0
pub uniform candleLight:f32=1.0
pub uniform boatHere:f32=0.0
pub uniform frost:f32=0.0
pub uniform burn:vec4=vec4(1.0,1.0,0.3,0.0)
pub uniform patina:f32=0.0
pub uniform rust:f32=0.0
pub uniform wetCopper:f32=0.0
pub uniform strength:f32=1.0
pub uniform optics:bool=true
pub uniform stress:vec4=vec4(0.0)
pub uniform thermal:vec4=vec4(0.0)
pub uniform tune:vec4=vec4(0.0)
pub state basinTile:r.State=r.State{joules:0.0,kg:1.0}
pub state timber:r.State=r.State{joules:0.0,kg:1.0}
pub state pan:r.State=r.State{joules:0.0,kg:1.0}
pub state test:r.Beam=r.Beam{}
pub state oxidation:vec4=vec4(0.0)
pub state steelOxide:vec4=vec4(0.0)
pub state flow:f32=0.0
pub state snow:f32=0.0
pub state stiffness:f32=0.0
pub state ice:f32=0.0
pub state power:f32=1.0
pub state elapsed:f32=0.0
pub state dent:f32=0.0
pub state impact:f32=0.0
pub state subsidence:f32=0.0
pub fn exposeMetals(sample:vec4){
 oxidation=vec4(0.0,sample.y,sample.x,0.0)
 steelOxide=vec4(0.0,sample.y,sample.z,0.0)
}
pub fn reset(){
 wick=r.sample(Wax_law,18.0,0.015,0.0);melt=0.0
 basinTile=r.sample(Fluid_law,6.0,0.8,0.0)
 timber=r.sample(Fuel_law,520.0,1.1,0.0)
 pan=r.sample(Vessel_law,200.0,1.25,0.0)
 test=r.Beam{}
 oxidation=vec4(0.0);steelOxide=vec4(0.0)
 flow=0.0;snow=0.0;ice=0.0;power=1.0;elapsed=0.0;dent=0.0
 stiffness=0.0;impact=0.0;subsidence=0.0
}
pub fn update(trial:i32,climate:vec4,load:f32,materialLoad:vec4,density:f32,wet:f32,dt:f32){
 elapsed+=dt
 if trial==1{
   let ambient=climate.x
   let temp=r.phase(Fluid_law,basinTile,0.101325).celsius
   basinTile=r.heat(basinTile,(ambient-temp)*3420.0,dt)
   let phase=r.phase(Fluid_law,basinTile,0.101325)
   ice=1.0-phase.liquid
   snow=saturate(snow+dt*clamp(-ambient*0.015,-0.39,0.34))
 }
 if trial==2{
   let spray=climate.y
   let last=timber.vapor
   let pair=r.exchange(Fuel_law,timber,Vessel_law,pan,0.21,0.000019,dt)
   pan=r.heat(pair.second,(12.0-r.phase(Vessel_law,pair.second,0.101325).celsius)*24.0,dt)
   timber=r.react(Fuel_law,pair.first,12.0,1.0,climate.z,241.0,spray,dt)
   flow=mix(flow,saturate((timber.vapor-last)*180.0),1.0-exp(-dt*2.3))
   power=timber.flame
 }
 if trial==3{
   var law=Fuel_law
   if materialLoad.x>1.0{law.load=materialLoad}
   let body=r.phase(law,r.sample(law,14.0,1.0,0.0),0.101325)
   let pressure=load/122.0
   let before=test.split
   test=r.flex(law,test,1.108,0.208,0.014,load,pressure,wet,0.0,body,dt)
   dent=r.strain(law,body,pressure)
   if test.split && !before{impact=1.0}
   else{impact=max(0.0,impact-1.76*dt)}
   let target=r.draft(0.081*(density-520.0)+load/9.81+wet*6.5,Fluid_spec.bulk.x,2.31)
   subsidence=mix(subsidence,target,1.0-exp(-dt*6.0))
 }
 if trial==4{
   let waxT=r.phase(Wax_law,wick,0.101325).celsius
   wick=r.heat(wick,(if climate.z>0.5{1180.0}else{0.0})+(16.0-waxT)*14.0,dt)
   melt=r.phase(Wax_law,wick,0.101325).liquid
   steelOxide=m.advance(Vessel_spec,steelOxide,climate.w,climate.w*1.21,dt)
   oxidation=m.advance(Metal_spec,oxidation,climate.w,climate.w*1.21,dt)
 }
}
pub fn sync(lit:f32,boat:bool,trial:i32,optical:bool,cost:f32,correction:vec4){
 candleLight=lit
 boatHere=if boat{1.0}else{0.0}
 frost=snow
 let t=r.phase(Fuel_law,timber,0.101325).celsius
 let steel=r.phase(Vessel_law,pan,0.101325).celsius
 let dark=saturate((t-150.0)/480.0)
 burn=if trial==2{vec4(power,dark,timber.consumed,flow)}else{vec4(1.0,1.0,0.31,0.0)}
 thermal=vec4(ice,steel,flow,t)
 rust=steelOxide.z;wetCopper=oxidation.y;patina=oxidation.z;optics=optical;strength=cost
 stress=vec4(test.bend,test.damage,if test.split{1.0}else{0.0},dent)
 tune=if trial==5{correction}else{vec4(0.0)}
}
pub fn dusting(f:Fragment,base:Surface,cover:f32)->Surface{
 if frost<0.001 || cover<=0.0{return base}
 var s=base
 let p=f.world
 let a=n.value3(p*9.4)+0.24*n.value3(p*41.0)
 let cold=1.0-smoothstep(0.46,1.4,length(p-vec3(1.63,0.96,2.75)))
 let field=saturate(cover)*frost*(1.0-0.93*cold)
 let amount=smoothstep(0.19,0.61,field*1.26+(a-0.67)*0.48)
 s.albedo=mix(base.albedo,mix(#9fb9d3,#fff9ea,saturate(0.42+a*0.38)),amount)
 s.rough=mix(s.rough,0.86,amount)
 s.height+=0.0014*amount*(a-0.4)
 s.metal*=1.0-amount
 s.clearcoat*=1.0-amount
 s.film_weight*=1.0-amount
 s.scatter=mix(s.scatter,vec3(0.27,0.31,0.37),amount)
 return s
}
fn crack(p:vec2)->f32{
 let cell=floor(p)
 let local=fract(p)
 var a=5.0
 var b=5.0
 for j in 0..9{
  let offset=vec2(f32(j%3)-1.0,f32(j/3)-1.0)
  let x=i32(cell.x+offset.x)
  let y=i32(cell.y+offset.y)
  let q=offset+vec2(n.hash2(x,y),n.hash2(y+17,x-51))-local
  let d=dot(q,q)
  b=min(b,max(d,a));a=min(a,d)
 }
 return 1.0-smoothstep(0.002,0.019,sqrt(b)-sqrt(a))
}
pub fn sea(f:Fragment,a:Medium)->Medium{
 var s=a
 if optics && strength>0.5{s.abbe=55.76}
 if boatHere>0.5{
   let u=(f.world.z-2.17)/1.87
   let span=0.614-0.39*u*u-0.165*u*u*u
   if abs(u)<0.95 && abs(f.world.x+0.55)<span*0.668{s.coverage=0.0}
 }
 let fraction=thermal.x
 if fraction<0.002{return s}
 let uv=f.world.xz
 let mass=n.fbm2(uv*1.3,3)
 let iceField=smoothstep(0.08,0.91,fraction*1.58+mass-0.77)
 let filaments=n.value2(uv*13.0)
 let fracture=crack(uv*0.59+vec2((mass-0.5)*0.036+filaments*0.007))*smoothstep(0.22,0.63,mass)
 let fine=0.5-n.value2(uv*47.0)
 let g=normalize(vec3(0.022*fine+0.029*fracture,1.0,0.034*(mass-0.5)))
 s.normal=normalize(mix(a.normal,g,iceField))
 s.ior=mix(a.ior,1.31,iceField)
 s.rough=mix(a.rough,0.18+0.43*mass,iceField)
 s.absorption=mix(a.absorption,vec3(1.64,0.65,0.38),iceField)
 s.scattering=mix(a.scattering,vec3(4.4,6.91,9.14)*(0.35+mass*1.2),iceField)
 s.foam=mix(a.foam,saturate(0.018+fracture*0.41+mass*0.22+fine*0.05),iceField)
 s.slope_variance*=1.0-iceField
 s.caustics*=1.0-iceField
 return s
}
pub fn etched(f:Fragment,base:Surface,moisture:f32,legacy:bool)->Surface{
 var s=base
 if optics && s.metal>0.001{s.spectrum=2.0}
 if moisture<=0.001{return s}
 let fleck=n.value3(f.local*126.0)
 let field=n.value3(f.local*13.0)*0.72+0.28*fleck
 let oxide=1.0-smoothstep(moisture-0.12,moisture+0.13,field)
 s.albedo=mix(s.albedo,mix(#411b0c,#cd5e25,fleck),oxide)
 s.metal*=1.0-oxide
 s.rough=mix(s.rough,0.89,oxide)
 s.clearcoat*=1.0-oxide
 if !legacy{
   let crust=smoothstep(0.04,0.83,oxide)
   s=m.powder(s,crust,fleck)
   let body=mix(#381b16,#944524,smoothstep(0.22,0.77,field+0.32*(fleck-0.5)))
   s.albedo=mix(s.albedo,body*(0.56+0.45*fleck),crust)
   s.film_weight=smoothstep(0.18,0.82,wetCopper*saturate(f.normal.y+0.18)+0.17*(field-0.5))
   s.film_rough=0.19+0.12*crust
   s.albedo*=1.0-0.2*s.film_weight*crust
 }
 s.height-=0.00071*oxide*fleck
 return s
}
// Dark / light material masks are used only for capturing a training region.
pub fn probe(s:Surface)->Surface{
 if tune.w<0.0{
   return Surface{normal:s.normal,albedo:vec3(0.0),glow:if tune.w< -1.5{vec3(0.0)}else{vec3(4.0)},unlit:true}
 }
 var result=s
 result.rough=clamp(tune.x+0.47*(s.rough-0.77),0.06,1.0)
 result.clearcoat=tune.y
 result.coat_rough=tune.z
 return result
}
