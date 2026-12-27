program "现场预算" {}
input rise:i32=0

on view(_a) {
  let cost = 1000 + 10 * rise
  let profit = 1500 - cost
  let cx = hud_size().x * 0.75
  rect(vec2(cx - 208.0,268.0),vec2(416.0,184.0),vec4(#006b5d,1.0),18.0)
  text(vec2(cx,300.0),26.0,vec4(1.0),CENTER,"全年利润")
  text(vec2(cx,354.0),44.0,vec4(1.0),CENTER,"{profit} 万元")
}

presentation {
  theme:"light",accent:#006b5d,toolbar:false,
  controls:{
    rise:{label:"成本涨幅",min:0,max:30,step:1,unit:"%"}
  },
  chapters:[{
    id:"budget",title:"现场预算",layout:"feature",duration:60s,
    body:"年度原案收入 1500 万元，预算成本 1000 万元。",
    nodes:[
      {kind:"control",id:"slider",control:"rise",label:"成本涨幅"},
      {kind:"action",id:"restore",action:"set",changes:{rise:0},label:"复原"}
    ]
  }]
}
