program "年度经营" {}
on view(_a) {
  let priorRevenue = 400 + 300 + 300 + 200
  let priorCost = 250 + 200 + 200 + 150
  let revenue = 500 + 400 + 350 + 250
  let cost = 300 + 250 + 250 + 200
  let priorProfit = priorRevenue - priorCost
  let profit = revenue - cost
  text(vec2(120.0,180.0),52.0,vec4(1.0),LEFT,"年度经营")
  text(vec2(120.0,308.0),32.0,vec4(1.0),LEFT,"上年利润 {priorProfit} 万元")
  text(vec2(120.0,382.0),32.0,vec4(1.0),LEFT,"预算年利润 {profit} 万元")
}
