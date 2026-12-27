// The three node counts are parameters, not a baked texture or recorded animation.
use form from "std/form"
use kit from "std/stock"
use noise from "std/noise"
const Y:vec3=vec3(0.0,1.0,0.0)
const X:vec3=vec3(1.0,0.0,0.0)
const Z:vec3=vec3(0.0,0.0,1.0)
const WARM:vec3=#ffb85a
const COOL:vec3=#43e1eb
const COLD:vec3=#a1ceff
const DARK:vec3=#103c55
mesh Board{
  form.bezel(transform(vec3(0.0),axis_angle(X,-90deg),vec3(1.0)),vec3(1.0,1.0,0.052),0.084,0.019,5)
  crease(28deg)
}
mesh Chip{
  form.bezel(transform(vec3(0.0),axis_angle(X,-90deg),vec3(1.0)),vec3(0.17,0.17,0.17),0.023,0.009,3)
  crease(28deg)
}
mesh Link{
  form.loopTube(vec3(0.0),X,Z,0.0031,0.00036)
}
mesh Bead{
  var last=0
  for i in 0..12{
    let a=-1.54+3.08*f32(i)/11.0
    let b=form.ellipse(transform(Y*sin(a),axis_angle(X,-90deg),vec3(1.0)),vec2(cos(a)),18)
    if i==0{form.cap(b,18,true)}else{form.bridge(last,b,18,true,false)}
    last=b
  }
  form.cap(last,18,false)
}
material Metal {
  surface(q){return Surface{albedo:q.tint.xyz,metal:0.84,normal:q.normal,rough:0.29,clearcoat:0.65,glow:0.035*q.tint.xyz}}
}
material Silicon{
  surface(q){
    let x=q.local.xz
    let pat=abs(fract(x*9.5)-vec2(0.5))
    let line=smoothstep(0.4,0.46,max(pat.x,pat.y))
    let a=abs(x)
    let r=max(a.x,a.y)
    let edge=smoothstep(0.93,0.968,r)*(1.0-smoothstep(0.974,0.99,r))
    let v=mix(q.tint.xyz,#113255,line)
    return Surface{albedo:v,normal:q.normal,rough:0.19,metal:0.76,clearcoat:0.93,glow:(line*0.06+edge*0.97)*COOL}
  }
}
material Pearl{
  surface(q){
    let f=pow(1.0-abs(dot(q.normal,q.view)),1.7)
    return Surface{albedo:q.tint.xyz,metal:0.46,normal:q.normal,rough:0.19,clearcoat:0.75,glow:q.tint.xyz*(0.32+1.83*f)}
  }
}
fn bar(a:vec3,b:vec3,r:f32,color:vec3){
  let angle=rotation_between(Y,normalize(b-a))
  draw kit.Pipe with kit.Lamp at transform((a+b)*0.5,angle,vec3(r,length(a-b)*0.5,r)) tint vec4(color,1.0)
}
fn mote(pt:vec3,r:f32,col:vec3){
  draw Bead with Pearl at transform(pt,NO_ROTATION,vec3(r)) tint vec4(col,1.0)
}
fn orbit(pt:vec3,r:f32,rot:quat,col:vec3){
  draw Link with kit.Lamp at transform(pt,rot,vec3(r)) tint vec4(col,1.0)
}
pub fn computer(t:f32,spread:f32){
  let c=vec3(0.0,1.9,0.0)
  let spin=yaw(0.21+0.23*sin(0.25*t))
  let distance=spread*0.68+0.27
  for i in 0..4{
    let rot=spin*yaw(f32(i)*90deg)
    for j in 0..22{
      let u=(f32(j)-10.5)*0.186
      let a=c+rot*vec3(u,-1.55,1.55)
      let b=c+rot*vec3(u,-1.55,3.06+noise.hash(j))
      let d=b+rot*vec3(u*0.61,0.0,0.65)
      let color=if j%3==1{WARM}else{COOL}
      bar(a,b,0.009,color*0.53)
      bar(b,d,0.009,color*0.48)
      mote(d,0.025,color*1.56)
      mote(mix(a,b,fract(0.46*t+noise.hash2(j,i))),0.021,color*3.0)
    }
  }
  for i in 0..4{
    let n=f32(i)
    let at=c+(n-1.5)*distance*Y
    let scale=2.42-n*0.28
    let color=if i==3{#087a8e}else{#0c354f}
    let pose=transform(at,spin,vec3(scale,1.55,scale))
    draw Board with Silicon at pose tint vec4(color,1.0)
    for j in 0..4{
      let rot=spin*yaw(90deg*f32(j))
      let start=at+rot*(Z*(scale*0.935))
      bar(start+rot*(X*0.865*scale)+Y*0.091,start-rot*(X*0.865*scale)+Y*0.091,0.015,if i%2==1{WARM*1.82}else{COOL*1.62})
      for k in 0..14{
        let u=(f32(k)-6.5)/7.5
        let pin=at+rot*(X*u*scale+Z*(scale+0.065))-0.04*Y
        draw kit.Block with Metal at transform(pin,rot,vec3(0.052,0.063,0.1)) tint vec4(WARM,1.0)
      }
    }
  }
  let face=c+(1.5*distance+0.201)*Y
  for i in 0..7{
    for j in 0..7{
      let height=0.09+0.125*(1.0+sin(f32(i)*0.68+f32(j)*0.91-1.44*t))
      let at=face+spin*vec3(f32(i-3)*0.384,0.0,f32(j-3)*0.384)
      let col=if i==3&&j==3{WARM*2.5}else{mix(#135871,COOL,height*2.14)}
      draw Chip with Pearl at transform(at+height*0.5*Y,spin,vec3(1.0,0.5+height*2.6,1.0)) tint vec4(col,1.0)
    }
  }
  for i in 0..24{
    let u=TAU*f32(i)/24.0
    let d=vec3(sin(u),0.0,cos(u))
    let at=c+spin*(d*(1.44/max(abs(d.x),abs(d.z))))
    let a=at-1.58*Y*distance
    let b=at+1.54*Y*distance
    bar(a,b,0.008,COOL*0.61)
    mote(mix(a,b,fract(0.55*t+u)),0.032,COOL*2.0)
  }
}
pub fn network(t:f32,provinces:i32,cities:i32,businesses:i32,level:i32){
  let c=vec3(0.0,2.1,0.0)
  for i in 0..17{
    let spin=yaw(0.06*t+f32(i)*PI/17.0)*axis_angle(X,90deg)
    orbit(c,1.06,spin,COOL*0.91)
  }
  for j in 0..13{
    let a=f32(j-6)*0.225
    orbit(c+Y*1.06*sin(a),1.06*cos(a),NO_ROTATION,COLD*1.35)
  }
  mote(c,0.47,COOL)
  for i in 0..3{
    let count=if i==0{provinces}else{if i==1{cities}else{businesses}}
    let col=if i==0{WARM}else{if i==1{COLD}else{COOL}}
    let rot=yaw(f32(i)*1.17)*axis_angle(X,0.38+0.33*f32(i))
    let size=2.31+f32(i)*0.68
    let weight=if level==0 || level==i+1{1.0}else{0.13}
    orbit(c,size,rot,col*weight*0.84)
    for j in 0..count{
      let a=TAU*f32(j)/f32(count)+0.112*t
      let d=rot*vec3(sin(a),0.0,cos(a))
      let at=c+d*size
      let base=c+d*1.06
      let r=if i==1{0.085}else{0.138}
      mote(at,r,col*weight*1.64)
      bar(base,at,0.006,col*0.56*weight)
      mote(mix(base,at,fract(t*0.44+noise.hash(j))),0.032,col*weight*3.8)
    }
  }
}
pub fn sandbox(t:f32,phase:i32){
  let c=vec3(0.0,2.1,0.0)
  let rot=yaw(0.31+t*0.089)
  let count=8
  for i in 0..count{
    for j in 0..count{
      for k in 0..count{
        let index=(i*count+j)*count+k
        let local=vec3(f32(i),f32(j),f32(k))-vec3(3.5)
        let wave=sin(1.2*t+f32(i+j+k)*0.34)
        let scale=if phase==0{0.46+0.21*noise.hash(index)}else{if phase==1{0.54+wave*0.02}else{0.414}}
        let gold=(i==3 || j==4) && k>1 && k<6
        let col=if gold{WARM}else{mix(DARK,COOL,0.08+0.45*noise.hash(index))}
        let pos=c+rot*(local*scale)
        let swing=if phase==0{0.53*noise.hash(index)}else{0.0}
        draw Chip with Pearl at transform(pos,rot*yaw(swing),vec3(0.72+0.17*wave)) tint vec4(col,1.0)
      }
    }
  }
  for i in 0..4{
    let q=rot*yaw(f32(i)*90deg)
    let a=c+q*vec3(2.03,0.0,2.03)
    bar(a-2.03*Y,a+2.03*Y,0.01,WARM*1.32)
    for j in 0..2{
      let b=a+Y*(f32(j)*4.06-2.03)
      bar(b,b-q*(X*4.06),0.01,WARM*1.32)
      mote(b,0.041,WARM*2.0)
    }
  }
}
