program "现场预算" { aspect:1.7777778 }
input rise:i32=0
state last:i32=0
state rate:i32=0
state dragging:bool=false

on tick(dt) {
  if rise != last {
    last = rise
    rate = rise
    if rate < 0 { rate = 0 }
    if rate > 30 { rate = 30 }
  }
}

on pointer down(p,button) {
  let x = 640.0 + p.x * 360.0
  let y = 360.0 - p.y * 360.0
  if x >= 142.0 && x <= 778.0 && y >= 366.0 && y <= 434.0 {
    dragging = true
    rate = i32((x - 150.0) / 20.0)
    if rate < 0 { rate = 0 }
    if rate > 30 { rate = 30 }
  }
  if x >= 160.0 && x <= 310.0 && y >= 520.0 && y <= 584.0 {
    dragging = false
    rate = 0
  }
}

on pointer move(p,delta) {
  if dragging {
    let x = 640.0 + p.x * 360.0
    rate = i32((x - 150.0) / 20.0)
    if rate < 0 { rate = 0 }
    if rate > 30 { rate = 30 }
  }
}
on pointer up(p,button) { dragging = false }

on view(_a) {
  let cost = 1000 + 10 * rate
  let profit = 1500 - cost
  let x = 160.0 + 20.0 * f32(rate)
  let ink = vec4(#102d37,1.0)
  let accent = vec4(#007363,1.0)
  let white = vec4(1.0)
  rect(vec2(0.0,0.0),vec2(1280.0,720.0),vec4(#f5f8f5,1.0),0.0)
  text(vec2(160.0,100.0),52.0,ink,LEFT,"现场预算")
  text(vec2(160.0,195.0),24.0,ink,LEFT,"年度原案收入 1500 万元，预算成本 1000 万元")
  text(vec2(160.0,310.0),26.0,ink,LEFT,"成本涨幅")
  text(vec2(760.0,302.0),34.0,accent,RIGHT,"{rate}%")
  rect(vec2(160.0,394.0),vec2(600.0,12.0),vec4(#c9d7d5,1.0),6.0)
  rect(vec2(160.0,394.0),vec2(x - 160.0,12.0),accent,6.0)
  circle(vec2(x,400.0),18.0,accent)
  circle(vec2(x,400.0),8.0,white)
  text(vec2(160.0,440.0),21.0,ink,CENTER,"0%")
  text(vec2(760.0,440.0),21.0,ink,CENTER,"30%")
  rect(vec2(160.0,520.0),vec2(150.0,64.0),accent,12.0)
  text(vec2(235.0,536.0),25.0,white,CENTER,"复原")
  rect(vec2(838.0,280.0),vec2(300.0,304.0),ink,18.0)
  text(vec2(988.0,334.0),24.0,white,CENTER,"全年利润")
  text(vec2(988.0,399.0),45.0,white,CENTER,"{profit} 万元")
}
