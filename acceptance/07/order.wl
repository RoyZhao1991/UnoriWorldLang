// G changes only the order of the two outside clusters.
// The visible 16 points keep identical slots and order in both modes.
use s from "std/stock"
program "Slot order" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayCloud:true,rayCloudGaps:true,curve:"linear"}
cloud {count:4096,positions:"xyz",radius:5,color:[0.65,0.45,0.3,0.8],additive:false}
state mode:i32=0
storage order:[i32;1] from mode
storage xyz:[vec4;4096]
on key "KeyG" down {mode=1-mode}

fn centre(i:i32,t:f32)->vec4 {
  if i>=4080 {
    let a=f32(i-4080)*0.39269908+t
    return vec4(2.0*cos(a),1.4*sin(a),4.004,1.0)
  }
  let row=if order[0]==0 {i} else {(i%2)*2040+i/2}
  let side=if row<2040 {-1.0} else {1.0}
  let u=f32(row%2040)
  return vec4(side*40.0+0.0003*u,side*40.0+sin(t+u),4.004,1.0)
}
compute initPos(i) start -> xyz {return centre(i,0.0)}
compute motion(i,step,_dt) tick -> xyz {return centre(i,0.012*f32(step))}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04}}
}
world {place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}
