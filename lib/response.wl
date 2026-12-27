// All extensive amounts are in SI. The laboratory can accelerate elapsed
// time or external flux. Pressure and stress are specified in MPa.
use m from "std/matter"
pub struct State {
 joules:f32, kg:f32, water:f32=0.0, consumed:f32=0.0,
 vapor:f32=0.0, flame:f32=0.0, ash:f32=0.0
}
pub struct Phase {celsius:f32, liquid:f32}
pub struct Contact {first:State,second:State,transfer:f32}
pub struct Beam {
 bend:f32=0.0,velocity:f32=0.0,stress:f32=0.0,
 damage:f32=0.0,split:bool=false,crush:f32=0.0
}
pub fn sample(l:m.Law,temp:f32,mass:f32,water:f32)->State{
 let kg=max(0.000001,mass)
 let cp=if temp>l.heat.z{l.optics.w}else{l.optics.z}
 let fusion=if temp>l.heat.z{l.heat.w}else{0.0}
 return State{joules:kg*(cp*(temp-l.heat.z)+fusion),kg:kg,water:max(0.0,water)}
}
pub fn phase(l:m.Law,s:State,pressure:f32)->Phase{
 let offset=l.optics.y*max(0.0,pressure-0.101325)
 let e=s.joules/max(0.000001,s.kg)-offset*l.optics.z
 let latent=l.heat.w
 if latent<=0.0{return Phase{celsius:l.heat.z+e/l.optics.z,liquid:0.0}}
 let t=min(0.0,e)/l.optics.z+max(0.0,e-latent)/l.optics.w
 return Phase{celsius:l.heat.z+offset+t,liquid:saturate(e/latent)}
}
pub fn heat(s:State,watts:f32,dt:f32)->State{
 var a=s;a.joules+=watts*max(0.0,dt);return a
}
// Pairwise explicit heat flow bounded at equilibrium. Neither side can
// overshoot, and every joule removed from one cell enters the other.
pub fn exchange(a:m.Law,x:State,b:m.Law,y:State,area:f32,gap:f32,dt:f32)->Contact{
 let k=2.0*a.heat.y*b.heat.y/max(0.000001,a.heat.y+b.heat.y)
 let ca=x.kg*min(a.optics.z,a.optics.w)
 let cb=y.kg*min(b.optics.z,b.optics.w)
 let diff=phase(a,x,0.101325).celsius-phase(b,y,0.101325).celsius
 let q=diff*min(ca*cb/max(0.000001,ca+cb),k*max(0.0,area)*max(0.0,dt)/max(0.00001,gap))
 return Contact{first:heat(x,-q,1.0),second:heat(y,q,1.0),transfer:q}
}
// A surface cell with a finite charge of fuel. Water is an additional
// reservoir, not part of dry mass. Vaporization consumes sensible heat.
pub fn react(l:m.Law,s:State,air:f32,oxygen:f32,external:f32,loss:f32,spray:f32,dt:f32)->State{
 let t=clamp(dt,0.0,0.1)
 var a=s
 let temp=phase(l,s,0.101325).celsius
 let leak=clamp(loss*t,0.0,0.95*l.heat.x*s.kg)
 a.joules+=external*t+(air-temp)*leak
 let fresh=max(0.0,spray*t)
 a.water+=fresh
 let available=max(0.0,(phase(l,a,0.101325).celsius-100.0)*s.kg*l.heat.x)
 let vapor=min(a.water,available/2256000.0)
 a.water-=vapor
 a.vapor+=vapor
 a.joules-=vapor*2256000.0
 let active=smoothstep(l.fire.x-16.0,l.fire.x+90.0,phase(l,a,0.101325).celsius)
 let dry=exp(-18.0*a.water/a.kg)
 let rate=l.fire.y*saturate(oxygen)*active*dry*(1.0-s.consumed)
 let delta=min(1.0-s.consumed,t*rate)
 a.consumed+=delta
 a.ash=a.kg*a.consumed*l.fire.w
 a.flame=if l.fire.y>0.0{saturate(rate/l.fire.y)}else{0.0}
 a.joules+=delta*a.kg*l.fire.z*0.21
 return a
}
pub fn remaining(s:State)->f32{return (1.0-s.consumed)*s.kg+s.ash+s.water}
pub fn strain(l:m.Law,p:Phase,pressure:f32)->f32{
 let thermal=l.load.w*0.000001*(p.celsius-20.0)
 return clamp(thermal-pressure/max(0.01,l.load.x),-0.48,0.26)
}
// Centre point load, simply supported rectangular cross section.
// Integrate a damped response toward static deflection, retain crushing
// and make damage irreversible even after the load is removed.
pub fn flex(l:m.Law,b:Beam,span:f32,width:f32,depth:f32,newtons:f32,pressure:f32,wet:f32,charring:f32,phaseState:Phase,dt:f32)->Beam{
 var out=b
 let t=clamp(dt,0.0,0.033333)
 let h=max(0.0001,depth)
 let w=max(0.0001,width)
 let lengthM=max(0.0001,span)
 let soft=(1.0-0.91*phaseState.liquid)*(1.0-0.78*smoothstep(95.0,440.0,phaseState.celsius))
 let retention=max(0.02,soft*(1.0-0.44*saturate(wet))*(1.0-0.92*saturate(charring)))
 let ratio=max(0.0,pressure)/max(0.001,l.load.z*retention)
 out.crush=saturate(b.crush+max(0.0,ratio-1.0)*t*0.43)
 let force=max(0.0,newtons)
 let stress=1.5*force*lengthM/(w*h*h)*0.000001
 let limit=max(0.001,l.load.y*retention)
 let r=stress/limit
 out.stress=stress
 if !b.split{
   out.damage=saturate(b.damage+t*(max(0.0,r-0.82)*2.8+max(0.0,ratio-1.0)*0.57))
   out.split=out.damage>=0.999 || r>1.82 || out.crush>0.87
 }
 let inertia=w*h*h*h/12.0
 let young=l.load.x*1000000.0*retention*(1.0-0.65*out.damage)
 let deflection=min(lengthM*0.19,force*lengthM*lengthM*lengthM/max(0.000001,48.0*young*inertia))
 let goal=if out.split{lengthM*0.25}else{deflection}
 out.velocity+=(196.0*(goal-b.bend)-23.0*b.velocity)*t
 out.bend=clamp(b.bend+out.velocity*t,0.0,lengthM*0.3)
 return out
}
pub fn draft(mass:f32,waterDensity:f32,area:f32)->f32{
 return max(0.0,mass)/max(0.0001,waterDensity*max(0.0,area))
}

// Projection to the graphics model. Parameters are (T, melt, char, damage).
use noise from "std/noise"
pub fn project(f:Fragment,s:Surface,response:vec4)->Surface{
 var a=s
 let temp=response.x
 let melted=response.y
 let burnt=response.z
 let damage=response.w
 let shade=noise.value3(f.local*42.0)
 let edge=abs(noise.value3(f.local*17.0+vec3(0.31*shade))-0.5)
 let fissure=damage*(1.0-smoothstep(0.005,0.027,edge))
 let charred=smoothstep(0.0,0.44,burnt)*smoothstep(0.0,0.46,burnt+shade-0.33)
 let coating=1.0-charred
 a.albedo=mix(s.albedo,mix(#211913,#9e9b91,smoothstep(0.65,1.0,burnt)*shade),charred)*(1.0-fissure*0.93)
 a.height=s.height*(1.0-melted)-fissure*0.0009
 a.rough=mix(mix(s.rough,0.129,melted),0.93,charred)
 a.clearcoat*=coating
 a.metal*=coating
 a.film_weight*=1.0-smoothstep(35.0,100.0,temp)
 a.glow+=vec3(4.3,0.68,0.083)*smoothstep(390.0,1100.0,temp)+vec3(2.37,2.4,0.63)*smoothstep(900.0,1600.0,temp)
 return a
}
pub fn projectMedium(f:Fragment,s:Medium,response:vec4,water:bool)->Medium{
 var a=s
 let g=noise.value3(f.local*27.0)
 let solid=1.0-response.y
 let crack=response.w*(1.0-smoothstep(0.001,0.049,abs(g-0.5)))
 a.rough=mix(s.rough,0.083,response.y)
 a.scattering+=vec3(crack*48.0)
 if water{
   a.ior=mix(1.33333,1.31,solid)
   a.rough+=solid*0.14
   a.scattering=vec3(crack*48.0)+vec3(8.0,12.0,16.0)*solid*(0.35+g)
 }
 return a
}
