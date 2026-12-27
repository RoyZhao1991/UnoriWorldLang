program "现场预算" {}
input rise:i32=0
output profit:i32=500
on tick(dt) {
  profit = 1500 - (1000 + 1000 * rise / 100)
}
presentation {
  theme:"light", accent:#007161, toolbar:false, autoplay:true, loop:true,
  controls:{rise:{min:0,max:30,step:1,unit:"%"}},
  chapters:[{
    id:"budget", title:"现场预算", duration:3600s,
    body:"年度原案收入 1500 万元，预算成本 1000 万元。",
    nodes:[
      {id:"annual",kind:"metric",label:"全年利润",path:"outputs.profit",unit:"万元"},
      {id:"adjust",kind:"control",control:"rise",label:"成本涨幅"},
      {id:"restore",kind:"action",action:"reset",label:"复原"}
    ]
  }]
}
