program "年度经营" {}
on view(_a) {
  // 各行依次为 East A、East B、West A、West B。每项以万元计。
  let prior = (400 - 250) + (300 - 200) + (300 - 200) + (200 - 150)
  let budget = (500 - 300) + (400 - 250) + (350 - 250) + (250 - 200)
  let ink = vec4(#163043, 1.0)
  let accent = vec4(#096957, 1.0)
  rect(vec2(0.0), hud_size(), vec4(#f6f5ef, 1.0), 0.0)
  text(vec2(104.0, 104.0), 54.0, ink, LEFT, "年度经营")
  line(vec2(104.0, 206.0), vec2(1176.0, 206.0), 2.0, ink)
  text(vec2(104.0, 276.0), 27.0, ink, LEFT, "全公司上年利润")
  text(vec2(104.0, 340.0), 60.0, ink, LEFT, "{prior} 万元")
  text(vec2(664.0, 276.0), 27.0, accent, LEFT, "全公司预算年利润")
  text(vec2(664.0, 340.0), 60.0, accent, LEFT, "{budget} 万元")
}
