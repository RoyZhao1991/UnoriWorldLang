// Afterimage. The camera sees only a mirror at z=0. A second path from
// the plaster to the sun projects the four stained-glass leaves onto it.
use s from "std/stock"
use form from "std/form"
use ball from "std/sphere"
use n from "std/noise"
program "蝶影   /   AFTERIMAGE" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:4,reflectionBounces:2,
        rayTriangles:2600,curve:"aces"}

state playing:bool=true
state frame:i32=0
state sunlit:bool=true
state gleam:bool=true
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
on key "KeyF" down {gleam=!gleam}
on key "KeyP" down {gilded=!gilded}
on key "KeyC" down {pierced=!pierced}
on key "KeyG" down {glass=!glass}
on key "KeyH" down {hud=!hud}
on key "KeyR" down {
  frame=0;playing=true;sunlit=true;gleam=true;glass=true;pierced=true;gilded=false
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
  for j in 0..193 {
    let v=f32(j)/192.0
    let scale=sqrt(max(0.0,sin(PI*v)))
    let a=if hind {-1.53+1.31*v} else {-0.28+1.37*v}
    let fore=1.33*scale+0.53*bell((v-0.59)*7.4)+0.22*(1.0-v)
    let rear=1.12*scale+0.16+0.47*bell((v-0.27)*23.0)
    let edge=if hind {rear} else {fore}
    let lobes=if hind {9.0} else {10.0}
    let r=max(0.042,edge*(1.0-0.021*cos(TAU*lobes*v)))
    let axis=r*vec3(side*cos(a),sin(a),0.0)
    let normal=vec3(0.0,0.0,-1.0)
    let h=0.015/r
    let p=vert_full(axis*h,normal,vec2(h,v))
    vert_full(axis,normal,vec2(1.0,v))
    if j>0 {form.bridge(p-2,p,2,false,side>0.0)}
  }
}
mesh PortUpper {leaf(-1.0,false)}
mesh StarUpper {leaf(1.0,false)}
mesh PortLower {leaf(-1.0,true)}
mesh StarLower {leaf(1.0,true)}
mesh Jewel {ball.unit(18,10)}
mesh Feelers {
  for i in 0..2 {
    let side=2.0*f32(i)-1.0
    var start=-1
    for j in 0..21 {
      let u=f32(j)/20.0
      let p=vec3(side*(0.024+0.072*u+0.132*u*u),0.107+0.71*u-0.19*u*u,-0.136)
      let w=0.007+0.015*bell((u-0.944)*15.0)
      start=form.ribbon(start,p-vec3(w,0.0,0.0),p+vec3(w,0.0,0.0),false)
    }
  }
}
material Enamel medium two_sided {
  surface(f){
    let u=f.uv.x
    let hind=f.tint.x
    let angle=atan2(f.local.y,abs(f.local.x))
    let v=if hind>0.5 {(angle+1.53)/1.31} else {(angle+0.28)/1.37}
    let grain=n.value2(f.local.xy*63.0)
    let spoke=v*(10.0-hind)+0.12*sin(PI*u)*sin(7.0*v)
    let mid=fract(spoke)-0.5
    let border=abs(mid)
    let seam=0.62+0.12*sin(PI*v)-0.07*hind+0.14*mid*mid
    let fan=0.35+0.14*sin(4.0*PI*v)+0.04*cos(11.0*PI*u)
    let vein=ink(0.50-border,0.027+0.041*(1.0-u))
    let rib=ink(u-seam,0.014)+ink(u-0.978,0.012)+ink(u-0.59-0.08*mid*mid,0.012)*0.28
    let bead=length(vec2((u-0.93)*39.0,mid*7.0))
    let slot=length(vec2((u-0.815)*16.0,mid*3.51))
    let lace=length(vec2((u-0.37-0.075*fan)*6.6,mid*4.14))
    let motes=0.50+0.36*cos(TAU*(spoke*0.312+0.08))
    let rim=1.0-smoothstep(0.371,0.473,abs(v-0.5))
    let cut=min(slot,min(bead,lace/motes))/max(rim,0.1)
    let cover=smoothstep(aperture-0.12,aperture+0.12,cut)
    let halo=ink(cut-1.0,0.21)
    let blue=mix(vec3(4.16,0.42,0.09),vec3(0.16,1.35,4.45),tone)
    let fire=mix(vec3(0.10,2.05,3.87),vec3(3.44,0.44,0.16),tone)
    let base=mix(blue,fire,smoothstep(0.59,0.71,v+0.33*hind+0.1*fan))
    let enamel=mix(base,vec3(0.18,1.04,1.77),0.76*ink(u-seam+0.048,0.044))
    let outer=smoothstep(seam-0.008,seam+0.008,u)
    let borderInk=vec3(3.97,3.34,2.74)*(0.91+0.41*motes)
    let line=sin(238.0*v+5.0*cos(2.5*u)+11.0*grain)
    let fleck=0.21*line+0.62*grain+0.33*sin(36.0*u-v*12.0)
    let patina=0.6+0.48*fan+fleck*0.34
    let gold=vec3(0.025,0.97,2.66)
    let tint=mix(enamel*patina,borderInk,outer)
    let color=mix(tint,gold,saturate(0.85*halo+0.68*ink(u-0.977,0.014)))+vec3(0.17*grain)
    let solder=saturate((vein+rib*0.89)*smoothstep(0.0,0.42,u)+1.0-rim)
    let loss=mix(color,vec3(7.2,6.4,5.6),solder)*mix(2.32,0.54,u)+vec3(1.14*bell(u*4.5))
    let foil=n.value2(4.2*f.local.xy)
    let ripple=vec3(0.015*(foil-0.5),0.016*(foil-0.5)+0.001*(grain-0.5),0.0)
    return Medium{normal:normalize(f.normal+ripple),ior:1.48,rough:0.0,thickness:0.029,absorption:loss/0.029,coverage:cover}
  }
}
material Bronze two_sided {
  surface(f){
    let gold=vec3(0.94,0.47,0.12)
    let ring=ink(abs(f.local.y)-0.61,0.085)+0.54*ink(cos(17.0*f.local.y),0.34)
    let bands=mix(vec3(0.063,0.023,0.017),gold,saturate(ring+f.tint.x))
    return Surface{normal:f.normal,rough:0.26,metal:0.69,albedo:bands,glow:0.057*bands}
  }
}
material Plaster {
  surface(f){
    let p=f.world.xy
    let q=vec2(p.x+0.47,1.23*p.y-0.51)
    let reed=p.x+1.19*p.y
    let light=0.42+0.56*n.value2(vec2(reed*1.67,p.y*0.12))
    let haze=n.fbm2(vec2(reed*0.72+0.03*clock,p.y*1.5),4)
    let sunspot=exp(-0.063*dot(q,q))
    let rim=exp(-0.19*dot(q,q))
    let lime=vec3(1.0,0.67,0.29)
    let turquoise=vec3(0.018,0.19,0.23)
    let dye=mix(turquoise,lime,smoothstep(0.15,0.75,sunspot+0.38*haze))
    let grain=n.value2(96.0*p)
    let field=(0.07+1.44*sunspot)*light*(0.63+0.49*haze+0.18*grain)
    let pos=p-vec2(3.7,-0.39)
    let winglight=exp(-0.30*dot(pos,pos))
    let wall=dye*field+vec3(1.03,0.89,0.99)*rim*0.38+vec3(0.36,0.27,0.15)*winglight
    var dust=vec3(0.0)
    for i in 0..3{
      let j=f32(i)
      let bokeh=p*(0.95+j*1.18)+vec2(0.042*clock+2.71*j,0.13*clock+0.61*j)
      let cell=floor(bokeh)
      let r=n.hash2(i32(cell.x)+i*5,i32(cell.y)+i*19)
      let d=length(fract(bokeh)-vec2(0.5+0.18*sin(733.0*r),0.5+0.18*cos(922.0*r)))
      let blur=(0.13+0.071*sin(17.8*r))*r/(1.0+j)
      let disc=(1.0-smoothstep(blur*0.37,blur+0.139-0.044*j,d))*pow(r,18.0)
      dust+=disc*vec3(1.15,0.56,0.12)*(0.23+0.091*j*j)
    }
    return Surface{normal:f.normal,albedo:wall,rough:1.0,glow:wall*0.12+dust}
  }
}
// A white strip above the view, edge-on to the key light. Its Fresnel
// image travels over the finite glass as each wing turns on its hinge.
mesh Ribbon {
  let p=vec3(0.0,1.494,1.089)
  let u=vec3(9.0,0.0,0.0)
  let v=vec3(0.0,-0.13,1.0)
  let a=vert(p-u-v)
  vert(p-u+v)
  vert(p+u+v)
  vert(p+u-v)
  quad(a,a+1,a+2,a+3)
}
material Strip two_sided{
  surface(f){
    let k=f.world.z
    let tint=vec3(1.0,0.86,0.64)
    let glow=bell((k-1.12)*3.08)+0.35*bell((k-0.56)*11.0)
    return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:tint*glow*6.45}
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
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.552}
  grade{bloom:0.15,vignette:0.81}
  let sunbeam=if sunlit {vec3(1.54,1.55,1.82)} else {vec3(0.0)}
  sun{dir:vec3(-0.754,0.13,-1.0),color:sunbeam,ambient:0.0}
  if gleam {draw Ribbon with Strip at translate(vec3(0.0))}
  let roll=tilt.x-0.21+0.10*sin(0.8*clock)
  let lift=0.121+0.078*sin(1.55*clock)
  // As a drag turns the long span into portrait, move the whole
  // mobile toward the wall. Its projected shadow follows the same pose.
  let depth=5.0+1.67*smoothstep(0.306,0.726,abs(sin(roll)))
  let origin=vec3(-0.94+0.12*sin(0.74*clock),lift,depth)
  let turn=axis_angle(vec3(0.0,0.0,1.0),roll)*yaw(tilt.y)
  let beat=0.21+0.37*sin(3.1*clock)
  let lag=0.18+0.32*sin(3.1*clock-0.42)
  if glass{
    let front=origin-vec3(0.0,0.0,0.061)
    draw PortLower with Enamel at transform(origin,turn*yaw(-lag),vec3(1.0)) tint vec4(1.0)
    draw StarLower with Enamel at transform(origin,turn*yaw(lag),vec3(1.0)) tint vec4(1.0)
    draw PortUpper with Enamel at transform(front,turn*yaw(-beat),vec3(1.0)) tint vec4(0.0)
    draw StarUpper with Enamel at transform(front,turn*yaw(beat),vec3(1.0)) tint vec4(0.0)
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
    let x=0.051*size.x
    let y=0.068*size.y
    let paper=vec4(#fff3dc,1.0)
    let amber=vec4(#ffca80,1.0)
    text(vec2(size.x-x,y),42.0,paper,RIGHT,"蝶 影")
    text(vec2(size.x-x,y+63.0),13.0,amber,RIGHT,"A F T E R I M A G E")
    text(vec2(x,size.y-y-12.0),14.0,paper,LEFT,"拖动转向    滚轮调孔径    C 镂空    G 彩玻    F 高光")
    text(vec2(size.x-x,size.y-y-12.0),14.0,paper,RIGHT,"L 日照    P 换色    空格 暂停    R 复位    H 隐藏")
  }
}
