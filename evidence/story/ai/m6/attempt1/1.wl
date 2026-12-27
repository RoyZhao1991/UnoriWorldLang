program "年度经营" {}

// 各项依次为 East A、East B、West A、West B，单位为万元。
on view(_a){
  let priorRevenue = 400 + 300 + 300 + 200
  let priorCost = 250 + 200 + 200 + 150
  let revenue = 500 + 400 + 350 + 250
  let cost = 300 + 250 + 250 + 200
  let priorProfit = priorRevenue - priorCost
  let profit = revenue - cost

  text(vec2(120.0,160.0),52.0,vec4(1.0),LEFT,"年度经营")
  text(vec2(120.0,303.0),34.0,vec4(1.0),LEFT,"上年利润 {priorProfit} 万元")
  text(vec2(120.0,383.0),34.0,vec4(1.0),LEFT,"预算年利润 {profit} 万元")
}
