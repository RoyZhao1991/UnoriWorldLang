program "年度经营" {}

on view(_a) {
  let priorEastA = 400 - 250
  let priorEastB = 300 - 200
  let priorWestA = 300 - 200
  let priorWestB = 200 - 150
  let priorProfit = priorEastA + priorEastB + priorWestA + priorWestB

  let budgetEastA = 500 - 300
  let budgetEastB = 400 - 250
  let budgetWestA = 350 - 250
  let budgetWestB = 250 - 200
  let budgetProfit = budgetEastA + budgetEastB + budgetWestA + budgetWestB

  text(vec2(120.0, 158.0), 52.0, vec4(1.0), LEFT, "年度经营")
  text(vec2(120.0, 310.0), 32.0, vec4(1.0), LEFT, "全公司上年利润 {priorProfit} 万元")
  text(vec2(120.0, 396.0), 32.0, vec4(1.0), LEFT, "全公司预算年利润 {budgetProfit} 万元")
}
