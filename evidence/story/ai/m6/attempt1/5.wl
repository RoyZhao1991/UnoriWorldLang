program "现场预算" {}
const REVENUE:i32=1500
const COST:i32=1000
input rise:i32=0
output profit:i32=500

on tick(_dt){
  profit = REVENUE - COST * (100 + rise) / 100
}

presentation {
  theme:"light",accent:#007161,toolbar:false,
  controls:{rise:{min:0,max:30,step:1,unit:"%",label:"成本涨幅"}},
  chapters:[{
    id:"budget",title:"现场预算",
    body:"原案收入 1500 万元，预算成本 1000 万元",
    nodes:[
      {kind:"metric",id:"annual",label:"全年利润",path:"outputs.profit",unit:"万元"},
      {kind:"control",id:"slider",control:"rise",label:"成本涨幅"},
      {kind:"action",id:"restore",label:"复原",action:"set",changes:{rise:0}}
    ]
  }]
}
