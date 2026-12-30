use stock from "std/stock"
program "光谱读数  /  ATTENUATION" {tick_rate:60hz}
input travel:f32=0.8
input density:f32=0.31
input bypass:bool=false
state bins:[f32;257]=[0.0;257]
state epoch:i32=0
output power:f32=0.0

fn through(value:f32,path:f32,loss:f32,clear:bool)->f32{
  if clear{return value}
  if path<=0.0{return value}
  let gain=exp(-path*loss)
  return value*gain
}
on tick(dt){
  let path=travel
  let loss=density
  let clear=bypass
  epoch+=1
  power=0.0
  for i in 0..257{
    let raw=0.2+f32((i*3+epoch)%257)/322.0
    let value=through(raw,path,loss,clear)
    bins[i]=value
    power+=value
  }
}
on view(a){
  camera{eye:vec3(0.0,1.7,10.0),look:vec3(0.0,0.6,0.0)}
  for i in 0..257{
    let h=bins[i]
    mount stock.Neon(vec3(f32(i-128)*0.038,h,0.0),vec3(0.013,h,0.013),#58eddb)
  }
}
