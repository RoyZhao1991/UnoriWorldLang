program "年度经营" {}

on view(_a) {
  // 各行依次计算上年与预算年的利润，金额均为万元。
  let eastAPrior = 400 - 250
  let eastABudget = 500 - 300
  let eastBPrior = 300 - 200
  let eastBBudget = 400 - 250
  let westAPrior = 300 - 200
  let westABudget = 350 - 250
  let westBPrior = 200 - 150
  let westBBudget = 250 - 200
  let prior = eastAPrior + eastBPrior + westAPrior + westBPrior
  let budget = eastABudget + eastBBudget + westABudget + westBBudget

  text(vec2(120.0,175.0),52.0,vec4(1.0),LEFT,"年度经营")
  text(vec2(120.0,300.0),32.0,vec4(1.0),LEFT,"全公司上年利润 {prior} 万元")
  text(vec2(120.0,380.0),32.0,vec4(1.0),LEFT,"全公司预算年利润 {budget} 万元")
}
