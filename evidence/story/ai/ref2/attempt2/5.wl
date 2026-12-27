program "现场预算" { aspect: 1.7777778 }
input rise:i32=0
state active:bool=false
state selected:i32=0
state previous:i32=0

on tick(_dt) {
  if rise != previous {
    previous = rise
    selected = i32(clamp(f32(rise), 0.0, 30.0))
  }
}
on pointer down(p, _button) {
  let x = 640.0 + p.x * 360.0
  let y = 360.0 - p.y * 360.0
  if x >= 160.0 && x <= 1120.0 && y >= 398.0 && y <= 462.0 {
    active = true
    selected = i32(clamp((x - 190.0) / 30.0 + 0.5, 0.0, 30.0))
  }
  if x >= 920.0 && x <= 1090.0 && y >= 536.0 && y <= 604.0 {
    selected = 0
    active = false
  }
}
on pointer move(p, _delta) {
  if active {
    let x = 640.0 + p.x * 360.0
    selected = i32(clamp((x - 190.0) / 30.0 + 0.5, 0.0, 30.0))
  }
}
on pointer up(_p, _button) { active = false }

on view(_a) {
  let income = 1500
  let base = 1000
  let profit = income - base - base * selected / 100
  let x = 190.0 + f32(selected) * 30.0
  let ink = vec4(#163043, 1.0)
  let green = vec4(#096957, 1.0)
  rect(vec2(0.0), hud_size(), vec4(#f6f5ef, 1.0), 0.0)
  text(vec2(190.0, 82.0), 50.0, ink, LEFT, "现场预算")
  text(vec2(190.0, 166.0), 24.0, ink, LEFT, "年度原案收入 {income} 万元    预算成本 {base} 万元")
  text(vec2(190.0, 238.0), 46.0, green, LEFT, "全年利润 {profit} 万元")
  text(vec2(190.0, 355.0), 26.0, ink, LEFT, "成本涨幅")
  text(vec2(1090.0, 355.0), 26.0, green, RIGHT, "{selected}%")
  line(vec2(190.0,430.0), vec2(1090.0,430.0), 10.0, vec4(#c5d5d2, 1.0))
  line(vec2(190.0,430.0), vec2(x,430.0), 10.0, green)
  circle(vec2(x,430.0), 19.0, green)
  circle(vec2(x,430.0), 8.0, vec4(1.0))
  text(vec2(190.0, 469.0), 21.0, ink, LEFT, "0%")
  text(vec2(1090.0, 469.0), 21.0, ink, RIGHT, "30%")
  rect(vec2(920.0,536.0), vec2(170.0,68.0), green, 12.0)
  text(vec2(1005.0, 553.0), 26.0, vec4(1.0), CENTER, "复原")
}
