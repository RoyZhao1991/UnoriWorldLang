// Move one row in a large grid. Resolve only the subset in the camera.
use idx from "std/spatialindex" with {CAPACITY:100000,CELL:4.0}
use stock from "std/stock"
state stepId:i32=0
state nearby:i32=0
state visible:i32=0
state tested:i32=0
state eye:vec3=vec3(0.0,0.0,10.0)
fn center(i:i32)->vec3{
  return vec3(f32(i%100)-50.0,f32((i/100)%100)-50.0, -3.0*f32(i/10000))
}
fn selectView(){
  nearby=idx.sphere(eye,12.0)
  tested=idx.tested()
  visible=idx.frustum(Camera{eye:eye,look:eye-vec3(0.0,0.0,1.0),range:14.0,fov:45deg},1.7777778)
}
on start{
  for i in 0..100000{idx.put(i,center(i),0.35)}
  selectView()
}
on tick(dt){
  stepId+=1
  let row=stepId%100
  let t=f32(stepId)*dt
  for k in 0..100{
    let id=row*100+k
    if k%10==0{idx.erase(id)}
    else{idx.put(id,center(id)+vec3(4.0*sin(t),0.0,0.4*cos(t)),0.35)}
  }
  eye=vec3(24.0*sin(t),18.0*cos(t),10.0)
  selectView()
}
on view(_a){
  camera{eye:eye,look:eye-vec3(0.0,0.0,1.0),range:14.0,fov:45deg}
  for k in 0..visible{
    let b=idx.bounds(idx.result(k))
    draw stock.Block with stock.Lamp at transform(b.xyz,NO_ROTATION,vec3(0.2)) tint vec4(0.18,0.74,0.9,1.0)
  }
}
