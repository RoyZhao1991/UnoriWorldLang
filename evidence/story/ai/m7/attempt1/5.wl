program "现场预算" {}
const REVENUE:i32 = 1500
const COST:i32 = 1000
input rise:i32 = 0
output profit:i32 = 500

on tick(_dt) {
  profit = REVENUE - COST - COST * rise / 100
}

presentation {
  theme:"light", accent:#007161, toolbar:false,
  controls:{
    rise:{label:"成本涨幅",min:0,max:30,step:1,unit:"%"}
  },
  chapters:[{
    id:"budget", title:"现场预算",
    body:"年度原案收入 1500 万元，预算成本 1000 万元",
    nodes:[
      {id:"result",kind:"metric",label:"全年利润",path:"outputs.profit",unit:"万元"},
      {id:"adjust",kind:"control",control:"rise",label:"成本涨幅"},
      {id:"reset",kind:"action",action:"reset",label:"复原"}
    ]
  }]
}
