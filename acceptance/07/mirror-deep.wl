// A white mirror looks back at two optically deep surfaces. The closer
// one scatters light, the farther one shows the glint of finite sources.
// 1 twin lamps, 2 sunlight, 3 backlit crest, 4 spotlight.
// Space flattens the waves and holes. Left / Right shift the bands.
// Up / Down change the phase. F adds foam, T gives it thickness,
// D removes all extinction. R restores the opening view.
use s from "std/stock"
program "07.03 · 潮线 / TIDELINES" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,
  rayTriangles:8,curve:"linear"}
input first:f32=0.5
input second:f32=0.5
state lights:i32=1
state bands:bool=true
state foam:bool=false
state thick:bool=false
state clear:bool=false
state drift:i32=0
state asymmetry:f32=0.125
uniform waves:bool=true
uniform slide:i32=0
uniform phase:f32=0.125
uniform dye:f32=1.0

on key "Digit1" down {lights=1}
on key "Digit2" down {lights=2}
on key "Digit3" down {lights=3}
on key "Digit4" down {lights=4}
on key "Space" down {bands=!bands}
on key "KeyD" down {clear=!clear}
on key "KeyF" down {foam=!foam}
on key "KeyT" down {thick=!thick}
on key "ArrowLeft" down {drift=max(-96,drift-8)}
on key "ArrowRight" down {drift=min(96,drift+8)}
on key "ArrowDown" down {asymmetry=max(-0.75,asymmetry-0.125)}
on key "ArrowUp" down {asymmetry=min(0.75,asymmetry+0.125)}
on key "KeyR" down {
  lights=1;bands=true;foam=false;thick=false;clear=false;drift=0;asymmetry=0.125
}

material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}
}
material Water medium deep {
  surface(f){
    let front=f.tint.x>0.0
    var n=f.normal
    var aperture=f.tint.w
    if waves {
      let p=f.world.xy
      let side=if front {1} else {-1}
      let q=floor(p*(360.0/(f.world.z+1.996))+vec2(0.5))
      let x=i32(q.x)-side*(72+2*slide)
      let y=400+side*i32(q.y)
      let band=((x*x/5+128*y)/1440)%10
      aperture+=0.25*f32(3-abs(band-5))
      let u=3.0*p.x+0.03*f32(slide)
      n=normalize(vec3(0.18*sin(u+cos(5.0*p.y)),0.15*cos(4.0*p.y-u),-1.0))
    }
    let weight=if front {dye} else {0.0}
    return Medium{normal:n,ior:if front {1.0} else {1.5},rough:0.45,
      scattering:weight*vec3(0.09,0.54,0.88),absorption:weight*vec3(0.81,0.26,0.12),
      phase:phase,foam:f.tint.z,thickness:f.tint.y,crest_path:0.72,
      slope_variance:0.012,pixel_variance:0.003,coverage:aperture}
  }
}
material Backdrop {
  surface(f){
    let a=f.world.xy-vec2(-2.3,0.8)
    let b=f.world.xy-vec2(2.8,-1.5)
    let warm=vec3(0.83,0.27,0.08)*exp(-0.12*dot(a,a))
    let cool=vec3(0.04,0.34,0.78)*exp(-0.10*dot(b,b))
    return Surface{unlit:true,normal:f.normal,albedo:vec3(0.0),glow:vec3(0.012,0.025,0.09)+warm+cool}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  grade{bloom:0.0,vignette:0.0}
  waves=bands && lights!=3
  phase=asymmetry
  dye=if clear {0.0} else {1.0}
  slide=drift
  let back=quat(0.0,1.0,0.0,0.0)
  let span=vec3(15.0,9.0,1.0)
  let bubbles=if foam {1.0} else {0.0}
  let width=if thick {0.2} else {0.0}
  let opening=if lights==3 {1.0} else {first}
  draw s.Panel with Water at transform(vec3(0.0,0.0,3.004),back,span) tint vec4(1.0,width,bubbles,opening)
  if lights!=3 {
    draw s.Panel with Water at transform(vec3(0.0,0.0,4.004),back,span) tint vec4(0.0,width,bubbles,second)
    draw s.Panel with Backdrop at transform(vec3(0.0,0.0,6.004),back,span)
  }
  if lights==2 {
    sun{dir:vec3(4.0,0.0,-1.0),color:vec3(1.8,1.65,1.45),ambient:0.0,source_angle:0.42}
  } else if lights==3 {
    sun{dir:vec3(1.25,0.0,1.0),color:vec3(2.1,4.9,8.0),ambient:0.0}
  } else {
    sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
    if lights==1 {
      light{at:vec3(-1.35,0.44,3.504),radius:4.0,color:vec3(1.9,0.43,0.17),size:0.23}
      light{at:vec3(1.35,-0.44,3.504),radius:4.5,color:vec3(0.15,1.18,1.95),size:0.18}
    } else {
      light{at:vec3(0.0,0.0,3.504),radius:3.0,color:vec3(1.8,1.25,0.62),
        axis:vec3(0.6,0.0,1.0),cone:52deg,size:0.09}
    }
  }
}
