// A freestanding instrument, all dimensions in meters. No Nightport assets.
use stock from "std/stock"
use kit from "std/parts"
use joint from "std/joint"
use space from "std/space"
program "Signal / 03" { tick_rate:60hz, frame_ms:16.6 }

const WIDTH:f32=0.96
const RISE:f32=0.238
const METAL:vec3=#406681
const GOLD:vec3=#f49b43
mesh Frame { kit.frame(translate(vec3(0.0)),vec3(WIDTH,0.42,0.083),0.164,0.057,5) }
mesh Bow { kit.bow(translate(vec3(0.0)),WIDTH,RISE,vec2(0.034,0.032),15) }
mesh Knob { kit.hub(translate(vec3(0.0)),0.076,0.085,0.014,24) }
part Meter() {
  place Frame with stock.Brushed tint vec4(METAL,1.0)
  mount stock.Plate(vec3(0.0,0.0,-0.059),vec3(0.907,0.373,0.016),#101720)
  for i in 0..13 {
    let x=joint.slot(i,13,1.58,0.058,0.036)
    let h=0.041+0.196*abs(sin(0.47*f32(i)))
    mount stock.Neon(vec3(x,-0.241+h,0.0),vec3(0.029,h,0.019),if i>9 { GOLD } else { #2ccecf })
  }
  let left=translate(vec3(-WIDTH,0.345,0.0))
  let right=translate(vec3(WIDTH,0.345,0.0))
  let bow=space.mate(left,translate(vec3(-WIDTH,0.0,0.0)))
  joint.check(bow*translate(vec3(WIDTH,0.0,0.0)),right,0.0001,0.1deg)
  place Bow with stock.Brushed at bow tint vec4(GOLD,1.0)
  for i in 0..2 {
    let point=vec3(f32(2*i-1)*0.906,0.32,0.029)
    let mountAt=joint.fit(translate(point),0.153,translate(vec3(0.0)),0.152,vec2(0.0005,0.0015))
    place Knob with stock.Brushed at mountAt tint vec4(GOLD,1.0)
    mount stock.Post(vec3(point.x,-0.544,0.0),0.192,0.043,METAL)
    mount stock.Plate(vec3(point.x,-0.74,0.0),vec3(0.118,0.038,0.25),METAL)
  }
}
world {mount Meter()}
state angle:f32=0.31
on pointer move(_p,d) { angle+=d.x*3.0 }
on view(_a) {
  camera {eye:vec3(sin(angle)*2.73,0.6,cos(angle)*2.73),look:vec3(0.0,-0.035,0.0),fov:43deg}
  sun {dir:normalize(vec3(-0.21,0.6,0.72)),color:#ffdeab*2.0,ambient:1.18}
  grade {bloom:0.23,exposure:1.21}
}
