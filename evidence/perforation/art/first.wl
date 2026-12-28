// Afterimage. The camera sees only a mirror at z=0. A second path from
// the plaster to the sun projects the four stained-glass leaves onto it.
use s from "std/stock"
use form from "std/form"
use ball from "std/sphere"
use n from "std/noise"
program "蝶影   /   AFTERIMAGE" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:4,rayTriangles:4800,curve:"aces"}

state playing:bool=true
state frame:i32=0
state sunlit:bool=true
state gilded:bool=false
state glass:bool=true
state pierced:bool=true
state hud:bool=true
state drag:bool=false
state tilt:vec2=vec2(0.0)
state opening:f32=1.0
uniform aperture:f32=1.0
uniform tone:f32=0.0
uniform clock:f32=0.0
on key "Space" down {playing=!playing}
on key "KeyL" down {sunlit=!sunlit}
on key "KeyP" down {gilded=!gilded}
on key "KeyC" down {pierced=!pierced}
on key "KeyG" down {glass=!glass}
on key "KeyH" down {hud=!hud}
on key "KeyR" down {
  frame=0;playing=true;sunlit=true;glass=true;pierced=true;gilded=false
  hud=true;drag=false;tilt=vec2(0.0);opening=1.0
}
on pointer down(_p,_b){drag=true}
on pointer up(_p,_b){drag=false}
on pointer move(_p,d){if drag {tilt.x+=2.3*d.x;tilt.y=clamp(tilt.y+2.0*d.y,-0.67,0.67)}}
on pointer wheel(d){opening=clamp(opening*exp(-0.12*d),0.28,1.55)}
on tick(_dt){if playing && !drag {frame+=1}}

fn bell(x:f32)->f32{return exp(-x*x)}
fn ink(x:f32,w:f32)->f32{return 1.0-smoothstep(0.55*w,w,abs(x))}
// Sample each scalloped outline once. UVs follow the ribs out from
// the hinge, so the openings stay registered while the glass rotates.
fn leaf(side:f32,hind:bool){
  for j in 0..97 {
    let v=f32(j)/96.0
    let scale=sqrt(max(0.0,sin(PI*v)))
    let a=if hind {-1.53+1.31*v} else {-0.28+1.23*v}
    let fore=1.33*scale+0.53*bell((v-0.59)*7.4)+0.22*(1.0-v)
    let rear=1.12*scale+0.16+0.62*bell((v-0.27)*26.0)
    let edge=if hind {rear} else {fore}
    let lobes=if hind {9.0} else {10.0}
    let r=max(0.042,edge*(1.0-0.023*cos(TAU*lobes*v)))
    let axis=r*vec3(side*cos(a),sin(a),0.0)
    let normal=vec3(0.0,0.0,-1.0)
    let h=0.015/r
    let p=vert_full(axis*h,normal,vec2(h,v))
    vert_full(axis,normal,vec2(1.0,v))
    if j>0 {form.bridge(p-2,p,2,false,side>0.0)}
  }
}
mesh Upper {leaf(1.0,false);leaf(-1.0,false)}
mesh Lower {leaf(1.0,true);leaf(-1.0,true)}
mesh Jewel {ball.unit(18,10)}
mesh Feelers {
  for i in 0..2 {
    let side=2.0*f32(i)-1.0
    var start=-1
    for j in 0..21 {
      let u=f32(j)/20.0
      let p=vec3(side*(0.024+0.125*u+0.16*u*u),0.107+0.53*u-0.18*u*u,-0.068)
      let w=0.005+0.012*bell((u-0.94)*15.0)
      start=form.ribbon(start,p-vec3(w,0.0,0.0),p+vec3(w,0.0,0.0),false)
    }
  }
}
material Enamel medium two_sided {
  surface(f){
    let u=f.uv.x
    let v=f.uv.y
    let hind=f.tint.x
    let grain=n.value2(f.local.xy*63.0)
    let spoke=v*(10.0-hind)+0.12*sin(PI*u)*sin(7.0*v)
    let mid=fract(spoke)-0.5
    let border=abs(mid)
    let seam=0.62+0.12*sin(PI*v)-0.07*hind+0.14*mid*mid
    let fan=0.35+0.14*sin(4.0*PI*v)+0.04*cos(11.0*PI*u)
    let vein=ink(0.50-border,0.018+0.032*(1.0-u))
    let rib=ink(u-seam,0.014)+ink(u-0.978,0.011)
    let bead=length(vec2((u-0.93)*39.0,mid*7.0))
    let slot=length(vec2((u-0.81)*14.0,mid*3.13))
    let lace=length(vec2((u-0.37-0.075*fan)*5.6,mid*4.45))
    let motes=0.51+0.35*cos(TAU*(spoke*0.312+0.08))
    let cut=min(slot,min(bead,lace/motes))
    let cover=smoothstep(aperture-0.075,aperture+0.075,cut)
    let halo=ink(cut-aperture,0.17)
    let blue=mix(vec3(3.35,0.61,0.28),vec3(0.16,1.4,3.65),tone)
    let fire=mix(vec3(0.10,1.62,3.27),vec3(3.05,0.4,0.16),tone)
    let base=mix(blue,fire,smoothstep(0.59,0.71,v+0.33*hind+0.1*fan))
    let enamel=mix(base,vec3(0.18,1.04,1.77),0.76*ink(u-seam+0.048,0.044))
    let outer=smoothstep(seam-0.008,seam+0.008,u)
    let borderInk=vec3(3.53,2.73,2.22)*(0.96+0.50*motes)
    let color=mix(enamel,borderInk,outer)+vec3(0.5*fan+0.24*grain)
    let solder=saturate(vein+rib+0.54*halo)
    let loss=mix(color,vec3(7.2,6.4,5.6),solder)*mix(1.46,0.70,u)
    return Medium{normal:f.normal,ior:1.48,rough:0.0,thickness:0.029,absorption:loss/0.029,coverage:cover}
  }
}
material Bronze two_sided {
  surface(f){
    let gold=vec3(0.94,0.47,0.12)
    let ring=ink(abs(f.local.y)-0.61,0.085)
    let bands=mix(vec3(0.063,0.023,0.017),gold,saturate(ring+f.tint.x))
    return Surface{normal:f.normal,rough:0.26,metal:0.69,albedo:bands,glow:0.057*bands}
  }
}
material Plaster {
  surface(f){
    let p=f.world.xy
    let q=p+vec2(0.64,-0.24)
    let reed=p.x+0.7*p.y
    let light=0.7+0.29*n.value2(vec2(reed*1.6,p.y*0.32))
    let haze=n.fbm2(vec2(reed*0.86+0.06*clock,p.y*1.5),4)
    let sunspot=exp(-0.069*dot(q,q))
    let lime=vec3(1.0,0.84,0.56)
    let turquoise=vec3(0.068,0.35,0.31)
    let dye=mix(turquoise,lime,smoothstep(0.07,0.66,sunspot+0.32*haze))
    let grain=n.value2(96.0*p)
    let field=(0.08+1.12*sunspot)*light*(0.76+0.34*haze+0.19*grain)
    let wall=dye*field
    return Surface{normal:f.normal,albedo:wall,rough:1.0,glow:wall*0.135}
  }
}
material Mirror {surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(2.1,1.2,1.0)) radiance vec3(0.0)
  place s.Panel with Plaster at transform(vec3(0.0,0.0,10.5),yaw(180deg),vec3(18.0,12.0,1.0))
}
sky(_d){return vec3(0.0)}
on view(_a){
  clock=f32(frame)/60.0
  aperture=if pierced {opening} else {-1.0}
  tone=if gilded {1.0} else {0.0}
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.48}
  grade{bloom:0.084,vignette:0.52}
  let sunbeam=if sunlit {vec3(1.35,1.36,1.48)} else {vec3(0.0)}
  sun{dir:vec3(-0.72,0.16,-1.0),color:sunbeam,ambient:0.0}
  let roll=tilt.x-0.17+0.10*sin(0.8*clock)
  let lift=0.08+0.11*sin(1.55*clock)
  let origin=vec3(-0.82+0.15*sin(0.74*clock),lift,5.0)
  let turn=axis_angle(vec3(0.0,0.0,1.0),roll)*yaw(tilt.y)
  let beat=0.38+0.31*sin(3.1*clock)
  if glass{
    draw Lower with Enamel at transform(origin,turn*axis_angle(vec3(1.0,0.0,0.0),beat*0.29),vec3(1.0)) tint vec4(1.0)
    draw Upper with Enamel at transform(origin-vec3(0.0,0.0,0.06),turn*axis_angle(vec3(1.0,0.0,0.0),-beat),vec3(1.0)) tint vec4(0.0)
  }
  let core=transform(origin,turn,vec3(1.0))
  draw Feelers with Bronze at core tint vec4(0.19)
  for i in 0..3{
    let pos=if i==0 {0.145} else {if i==1 {0.0} else {-0.29}}
    let size=if i==0 {vec3(0.068)} else {if i==1 {vec3(0.084,0.155,0.084)} else {vec3(0.044,0.245,0.042)}}
    let pose=transform_mul(core,transform(vec3(0.0,pos,-0.12),NO_ROTATION,size))
    draw Jewel with Bronze at pose tint vec4(if i==1 {0.52} else {0.035})
  }
  if hud{
    let size=hud_size()
    let x=0.054*size.x
    let y=0.080*size.y
    let paper=vec4(#fff3dc,1.0)
    let amber=vec4(#ffca80,1.0)
    text(vec2(size.x-x,y),42.0,paper,RIGHT,"蝶 影")
    text(vec2(size.x-x,y+63.0),13.0,amber,RIGHT,"A F T E R I M A G E")
    text(vec2(x,size.y-y-12.0),14.0,paper,LEFT,"拖动转向    滚轮调孔径    C 镂空    G 彩玻")
    text(vec2(size.x-x,size.y-y-12.0),14.0,paper,RIGHT,"L 日照    P 换色    空格 暂停    R 复位    H 隐藏")
  }
}
