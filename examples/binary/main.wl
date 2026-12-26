// A circular two-body system with a fixed total mass of four solar masses.
// Distances in AU and time in years, with the stellar radii enlarged for clarity.
use noise from "std/noise"
program "双星之舞 · 沧循轨道实验室" { tick_rate: 60hz, aspect: 1.7777778 }
const ink: vec4 = vec4(0.95, 0.96, 0.98, 1.0)
const soft: vec4 = vec4(0.64, 0.72, 0.81, 1.0)
const gold: vec4 = vec4(1.0, 0.78, 0.47, 1.0)
const blue: vec4 = vec4(0.52, 0.85, 1.0, 1.0)
const rim: vec4 = vec4(0.56, 0.72, 0.91, 0.24)
const origin: vec2 = vec2(863.0, 352.0)
state chapter: i32 = 0
state ratio: f32 = 2.0
state axis: f32 = 2.4
state tilt: f32 = 34.0
state phase: f32 = 0.4
state paused: bool = false
state drag: i32 = 0

fn period() -> f32 { return sqrt(axis * axis * axis / 4.0) }
fn point_on(angle: f32, radius: f32) -> vec2 { return vec2(cos(angle), sin(angle)) * radius }
fn param() -> f32 {
  if chapter == 0 { return (ratio - 1.0) / 3.0 }
  if chapter == 1 { return (axis - 1.0) / 1.8 }
  return tilt / 90.0
}
fn set_param(x: f32) {
  let v = clamp(x, 0.0, 1.0)
  if chapter == 0 { ratio = 1.0 + 3.0 * v }
  else { if chapter == 1 { axis = 1.0 + 1.8 * v } else { tilt = v * 90.0 } }
}
fn select_page(n: i32) { chapter = (n + 3) % 3; drag = 0 }
on key "ArrowRight" down { select_page(chapter + 1) }
on key "ArrowLeft" down { select_page(chapter - 1) }
on key "ArrowUp" down { set_param(param() + 0.05) }
on key "ArrowDown" down { set_param(param() - 0.05) }
on key "Space" down { paused = !paused }
on key "KeyR" down { restart() }
on pointer down(p, _button) {
  let x = p.x * 360.0 + 640.0
  let y = 360.0 - p.y * 360.0
  if y < 86.0 && x >= 837.0 && x < 1227.0 { select_page(i32((x - 837.0) / 130.0)) }
  else { if abs(y - 441.0) < 30.0 && x > 40.0 && x < 462.0 { drag = 1; set_param((x - 70.0) / 366.0) }
  else { if y > 627.0 {
    if x < 170.0 { paused = !paused }
    if x >= 170.0 && x < 280.0 { restart() }
    if x > 1040.0 { select_page(chapter + 1) }
  } else { if distance(vec2(x, y), origin) < 270.0 { drag = 2 } } } }
}
on pointer move(p, d) {
  if drag == 1 { set_param((p.x * 360.0 + 570.0) / 366.0) }
  if drag == 2 { phase += d.x * 2.6; tilt = clamp(tilt - d.y * 75.0, 0.0, 90.0) }
}
on pointer up(_p, _button) { drag = 0 }
on tick(dt) {
  if !paused && drag != 2 { phase = (phase - dt * TAU / (period() * 8.0)) % TAU }
}

fn ellipse(pos: vec2, a: vec2, b: vec2, width: f32, color: vec4) {
  let da = a * 0.55228475
  let db = b * 0.55228475
  curve(pos+a,pos+a+db,pos+b+da,pos+b,width,color)
  curve(pos+b,pos+b-da,pos-a+db,pos-a,width,color)
  curve(pos-a,pos-a-db,pos-b-da,pos-b,width,color)
  curve(pos-b,pos-b+da,pos+a-db,pos+a,width,color)
}
fn skyfield() {
  rect(vec2(0.0), vec2(1280.0,720.0), vec4(0.024,0.046,0.093,1.0),0.0)
  radial(origin, 608.0, vec4(0.09,0.19,0.32,0.9), vec4(0.045,0.094,0.17,0.0))
  radial(vec2(620.0,456.0), 378.0, vec4(0.42,0.21,0.13,0.13), vec4(0.42,0.21,0.13,0.0))
  for i in 1..216 {
    let k = noise.hash(i+791)
    let v = vec2(465.0 + noise.hash(i) * 848.0, 94.0 + noise.hash(i+316) * 516.0)
    circle(v, 0.34 + 0.92 * k * k * k, vec4(0.72,0.84,1.0,0.12 + k * 0.53))
    if k > 0.975 { radial(v, 5.8, vec4(0.64,0.82,1.0,0.27), vec4(0.64,0.82,1.0,0.0)) }
  }
  ellipse(origin,vec2(250.0,0.0),vec2(0.0,250.0),0.65,rim)
  for j in 0..120 {
    let u = f32(j) * TAU / 120.0
    let major = j % 10 == 0
    let l = if major { 9.0 } else { 3.0 }
    line(origin+point_on(u,254.0),origin+point_on(u,254.0+l),if major { 1.3 } else { 0.8 },if major { soft } else { rim })
  }
}
fn star(p: vec2,r: f32,c: vec3,surface: vec3) {
  let transparent = vec4(c,0.0)
  radial(p, r * 4.8, vec4(c,0.17),transparent)
  radial(p, r * 2.3, vec4(c,0.34),transparent)
  radial(p, r * 1.39, vec4(c,0.57),transparent)
  for j in 0..64 {
    let d = f32(j) * TAU / 64.0
    line(p+point_on(d,r),p+point_on(d,r * (1.0+noise.hash(j)*0.25)),0.62,vec4(c,0.28))
  }
  circle(p,r+0.8,vec4(c,0.7))
  radial(p,r,vec4(1.0),vec4(surface,1.0))
  radial(p-vec2(r*0.17,r*0.17),r*0.8,vec4(1.0,1.0,0.96,0.71),vec4(1.0,0.98,0.86,0.0))
}
fn pair() {
  let a = vec2(0.932327, -0.361615)
  let b = vec2(0.361615, 0.932327) * cos(tilt * PI / 180.0)
  let r1 = 106.0 * axis / (ratio + 1.0)
  let r2 = r1 * ratio
  let pos = a * cos(phase) + b * sin(phase)
  let p1 = origin - pos * r1
  let p2 = origin + pos * r2
  ellipse(origin,a*r1,b*r1,1.15,vec4(gold.xyz,0.58))
  ellipse(origin,a*r2,b*r2,1.15,vec4(blue.xyz,0.57))
  line(p1,p2,0.85,vec4(0.85,0.92,1.0,0.34))
  let warm = vec3(1.0,0.43,0.1)
  let cold = vec3(0.18,0.65,1.0)
  let ra = 33.0 + 4.0 * ratio
  let rb = 30.0 - 2.0 * ratio
  if sin(phase) < 0.0 {
    star(p2,rb,cold,vec3(0.44,0.82,1.0))
    star(p1,ra,warm,vec3(1.0,0.66,0.22))
  } else {
    star(p1,ra,warm,vec3(1.0,0.66,0.22))
    star(p2,rb,cold,vec3(0.44,0.82,1.0))
  }
  line(origin-vec2(5.0,0.0),origin+vec2(5.0,0.0),1.2,ink)
  line(origin-vec2(0.0,5.0),origin+vec2(0.0,5.0),1.2,ink)
}
fn header() {
  let c = vec2(87.0,49.0)
  ellipse(c, vec2(19.0,-9.0), vec2(4.0,8.5), 1.5, gold)
  circle(c,6.0,gold)
  circle(c+vec2(14.0,-11.0),2.8,ink)
  text(vec2(124.0,35.0),19.0,ink,LEFT,"沧循    /    轨道实验室")
  for i in 0..3 {
    let x = 902.0 + 130.0 * f32(i)
    let col = if i == chapter { gold } else { soft }
    if i == 0 { text(vec2(x,37.0),16.0,col,CENTER,"01   质量") }
    if i == 1 { text(vec2(x,37.0),16.0,col,CENTER,"02   距离") }
    if i == 2 { text(vec2(x,37.0),16.0,col,CENTER,"03   视角") }
  }
  let tab = 902.0 + 130.0 * f32(chapter)
  line(vec2(tab-37.0,72.0),vec2(tab+37.0,72.0),1.5,gold)
}
fn copy() {
  text(vec2(70.0,132.0),13.0,gold,LEFT,"B I N A R Y     S T A R S      /      0{chapter + 1}")
  if chapter == 0 {
    text(vec2(66.0,167.0),59.0,ink,LEFT,"双星之舞")
    text(vec2(70.0,266.0),20.0,soft,LEFT,"两颗恒星围绕共同的质心旋转。")
    text(vec2(70.0,299.0),20.0,soft,LEFT,"哪颗更重，哪颗就离中心更近。")
    text(vec2(70.0,387.0),17.0,ink,LEFT,"质量比     金色 / 蓝色")
    text(vec2(436.0,377.0),27.0,gold,RIGHT,"{ratio:.2}  ∶  1")
    text(vec2(70.0,462.0),14.0,soft,LEFT,"等质量")
    text(vec2(436.0,462.0),14.0,soft,RIGHT,"4 倍")
  }
  if chapter == 1 {
    text(vec2(66.0,167.0),59.0,ink,LEFT,"远了，慢了")
    text(vec2(70.0,266.0),20.0,soft,LEFT,"保持总质量不变，拉开两颗星。")
    text(vec2(70.0,299.0),20.0,soft,LEFT,"间距增加一倍，周期约为原来的 2.83 倍。")
    text(vec2(70.0,387.0),17.0,ink,LEFT,"两星的实际间距")
    text(vec2(436.0,377.0),27.0,gold,RIGHT,"{axis:.2}  AU")
    text(vec2(70.0,462.0),14.0,soft,LEFT,"1 AU")
    text(vec2(436.0,462.0),14.0,soft,RIGHT,"2.8 AU")
  }
  if chapter == 2 {
    text(vec2(66.0,167.0),59.0,ink,LEFT,"换个角度")
    text(vec2(70.0,266.0),20.0,soft,LEFT,"从正面看，圆轨道清晰可见。")
    text(vec2(70.0,299.0),20.0,soft,LEFT,"转到侧面，双星会在视线里交替遮挡。")
    text(vec2(70.0,387.0),17.0,ink,LEFT,"轨道倾角")
    text(vec2(436.0,377.0),27.0,gold,RIGHT,"{tilt:.0}°")
    text(vec2(70.0,462.0),14.0,soft,LEFT,"正面")
    text(vec2(436.0,462.0),14.0,soft,RIGHT,"侧面")
  }
  let v = 70.0 + 366.0 * param()
  line(vec2(70.0,441.0),vec2(436.0,441.0),4.0,rim)
  line(vec2(70.0,441.0),vec2(v,441.0),4.0,gold)
  circle(vec2(v,441.0),10.5,gold)
  circle(vec2(v,441.0),4.0,vec4(0.15,0.1,0.07,1.0))
  text(vec2(70.0,532.0),14.0,soft,LEFT,"总质量")
  text(vec2(70.0,557.0),21.0,ink,LEFT,"4 个太阳质量")
  text(vec2(274.0,532.0),14.0,soft,LEFT,"公转周期")
  let years = period()
  text(vec2(274.0,557.0),21.0,ink,LEFT,"{years:.2} 年")
}
fn controls() {
  line(vec2(70.0,624.0),vec2(1210.0,624.0),0.7,rim)
  if paused { text(vec2(70.0,649.0),18.0,ink,LEFT,"▶   继续") }
  else { text(vec2(70.0,649.0),18.0,ink,LEFT,"Ⅱ   暂停") }
  text(vec2(182.0,649.0),18.0,soft,LEFT,"↺   重置")
  text(vec2(640.0,652.0),14.0,soft,CENTER,"拖动滑块调节参数    ·    拖动星图改变视角    ·    恒星大小为示意")
  if chapter == 0 { text(vec2(1210.0,648.0),18.0,gold,RIGHT,"下一节    距离    →") }
  if chapter == 1 { text(vec2(1210.0,648.0),18.0,gold,RIGHT,"下一节    视角    →") }
  if chapter == 2 { text(vec2(1210.0,648.0),18.0,gold,RIGHT,"回到开头    ↺") }
}
on view(_alpha) { skyfield(); pair(); header(); copy(); controls() }
