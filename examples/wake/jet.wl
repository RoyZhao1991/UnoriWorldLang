// Local plumes inherit the velocity of their emitter, then evolve in world space.
use drops from "std/particles" with {CAPACITY:620}
use n from "std/noise"
use kit from "std/stock"
const UP:vec3=vec3(0.0,1.0,0.0)
pub fn reset(){drops.clear()}
pub fn evolve(dt:f32){
 let k=drops.count()
 for j in 0..k{
   let i=k-1-j
   let p=drops.step(i,dt,UP*(-9.81),vec3(0.0),0.055)
   if p.pos.y< -0.036 || p.age>0.68{drops.remove(i)}
 }
}
pub fn eject(p:vec2,dir:vec2,h:f32,v:f32,bank:f32,id:i32,clock:i32){
 if v<1.7{return}
 let amount=saturate((v-1.7)/18.0)
 let nose=vec3(dir.x,0.0,dir.y)
 let right=vec3(-dir.y,0.0,dir.x)
 let origin=vec3(p.x,max(h,0.036),p.y)
 let seed=clock*891+id*937
 let count=if id==0{6}else{3}
 for i in 0..count{
   let r=seed+i*200
   let side=if (i+clock)%2==0{1.0}else{-1.0}
   let m=n.hash(r+31)
   let jet=i==2
   let spread=if jet{0.0}else{side*(0.51+0.14*m)}
   let pos=origin+right*spread-nose*(if jet{1.58}else{0.14+1.18*n.hash(r)})
   let rise=(if jet{3.15}else{0.86+2.17*m})*(1.0-side*bank*0.38)
   let vel=right*side*(if jet{0.66}else{1.81+3.32*n.hash(r+17)})+UP*rise
   let size=if i>3{0.048+0.11*m}else{0.145+0.22*n.hash(r+4)}
   drops.spawn(pos,vel*amount+nose*(if jet{-0.28*v}else{v*0.66}),size*amount,r)
 }
}
material Spindrift blend two_sided{
 surface(f){
   let uv=f.uv-vec2(0.5)
   let u=uv+f.tint.xy
   let edge=1.0-smoothstep(0.03,0.49,length(uv))
   let cloud=n.fbm2(u*7.0,3)
   let salt=n.value2(u*56.0)
   let spray=smoothstep(0.32,0.76,cloud*0.78+salt*0.39)
   let opacity=saturate(0.8*edge*(spray*0.83+smoothstep(0.63,0.87,salt)*1.75)*f.tint.w)
   return Surface{normal:normalize(f.normal*0.36+vec3(uv.x,0.87,uv.y)),albedo:#d4e4e7,rough:0.41,opacity:opacity,glow:vec3(0.25,0.32,0.35)*(0.61+spray)}
 }
}
pub fn plumes(eye:vec3){
 for i in 0..drops.count(){
   let p=drops.get(i)
   let v=eye-p.pos
   let len=length(v)
   if len>0.35 && len<81.0{
    let w=p.radius*(1.91+p.age*6.6)
    let opacity=(1.0-smoothstep(0.17,0.67,p.age))*smoothstep(0.35,1.78,len)*smoothstep(-0.05,0.1,p.pos.y)
    let bill=rotation_between(vec3(0.0,0.0,1.0),v/len)
    draw kit.Panel with Spindrift at transform(p.pos,bill,vec3(w,w*0.77,1.0)) tint vec4(n.hash(p.tag)*124.0,n.hash(p.tag+9)*44.0,0.0,opacity)
   }
 }
}
