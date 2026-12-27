program "现场预算" { aspect: 1.7777778 }
input rise:i32 = 0
state applied:i32 = 0
state previous:i32 = 0
state dragging:bool = false

on tick(_dt) {
  if rise != previous {
    previous = rise
    applied = rise
    if applied < 0 { applied = 0 }
    if applied > 30 { applied = 30 }
  }
}

on pointer down(p, _button) {
  if p.x >= -1.07 && p.x <= 1.07 && p.y >= -0.34 && p.y <= -0.16 {
    dragging = true
    applied = i32(floor(clamp((p.x + 1.0) * 15.0, 0.0, 30.0) + 0.5))
  }
  if p.x >= 0.5 && p.x <= 1.0 && p.y >= -0.75 && p.y <= -0.55 {
    applied = 0
    dragging = false
  }
}
on pointer move(p, _delta) {
  if dragging {
    applied = i32(floor(clamp((p.x + 1.0) * 15.0, 0.0, 30.0) + 0.5))
  }
}
on pointer up(_p, _button) { dragging = false }

on view(_a) {
  let profit = 1500 - 1000 - applied * 10
  let knob = 280.0 + f32(applied) * 24.0
  let ink = vec4(#183a3e, 1.0)
  let teal = vec4(#007363, 1.0)
  rect(vec2(0.0), hud_size(), vec4(#f4f5ef, 1.0), 0.0)
  text(vec2(280.0, 72.0), 46.0, ink, LEFT, "现场预算")
  text(vec2(280.0, 150.0), 24.0, ink, LEFT, "原案收入 1500 万元 · 预算成本 1000 万元")
  text(vec2(280.0, 232.0), 40.0, ink, LEFT, "全年利润")
  text(vec2(1000.0, 214.0), 60.0, teal, RIGHT, "{profit} 万元")
  text(vec2(280.0, 360.0), 26.0, ink, LEFT, "成本涨幅")
  text(vec2(1000.0, 356.0), 32.0, teal, RIGHT, "{applied}%")
  line(vec2(280.0, 450.0), vec2(1000.0, 450.0), 8.0, vec4(#bfcec9, 1.0))
  line(vec2(280.0, 450.0), vec2(knob, 450.0), 8.0, teal)
  circle(vec2(knob, 450.0), 17.0, teal)
  text(vec2(280.0, 482.0), 21.0, ink, LEFT, "0%")
  text(vec2(1000.0, 482.0), 21.0, ink, RIGHT, "30%")
  rect(vec2(820.0, 558.0), vec2(180.0, 72.0), teal, 12.0)
  text(vec2(910.0, 577.0), 28.0, vec4(1.0), CENTER, "复原")
}
