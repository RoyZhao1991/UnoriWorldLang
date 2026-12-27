program "现场预算" {}
input rise:i32=0
output profit:i32=500

on tick(dt) {
  let cost = 1000 + 10 * rise
  profit = 1500 - cost
}

presentation {
  theme:"light", accent:#007161, toolbar:false, autoplay:true,
  controls:{
    rise:{label:"成本涨幅",min:0,max:30,step:1,unit:"%"}
  },
  chapters:[{
    id:"budget",title:"现场预算",duration:86400s,
    body:"年度原案收入 1500 万元，预算成本 1000 万元。",
    nodes:[
      {kind:"text",id:"result",text:"全年利润 {outputs.profit} 万元",level:2},
      {kind:"control",id:"slider",control:"rise",label:"成本涨幅"},
      {kind:"action",id:"restore",action:"set",changes:{rise:0},label:"复原"}
    ]
  }]
}
