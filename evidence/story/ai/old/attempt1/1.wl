program "年度经营" {}
on view(_a) {
  let priorRevenue = 400 + 300 + 300 + 200
  let priorCost = 250 + 200 + 200 + 150
  let revenue = 500 + 400 + 350 + 250
  let cost = 300 + 250 + 250 + 200
  let priorProfit = priorRevenue - priorCost
  let profit = revenue - cost

  let ink = vec4(#183a3e, 1.0)
  let teal = vec4(#007363, 1.0)
  rect(vec2(0.0), hud_size(), vec4(#f4f5ef, 1.0), 0.0)
  text(vec2(120.0, 106.0), 56.0, ink, LEFT, "年度经营")
  text(vec2(120.0, 191.0), 23.0, ink, LEFT, "全公司 · 东区与西区合计")
  line(vec2(120.0, 260.0), vec2(1160.0, 260.0), 2.0, ink)
  text(vec2(120.0, 340.0), 29.0, ink, LEFT, "上年利润")
  text(vec2(120.0, 410.0), 56.0, ink, LEFT, "{priorProfit} 万元")
  text(vec2(680.0, 340.0), 29.0, teal, LEFT, "预算年利润")
  text(vec2(680.0, 410.0), 56.0, teal, LEFT, "{profit} 万元")
}
