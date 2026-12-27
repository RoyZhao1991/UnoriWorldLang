// V02. Amounts are exact decimal strings. The ornamental orbit follows simulation time.
program "年度经营报告 · 北岸制造" {}
input chapter:i32=0
input storyTime:f32=0.0
input stopped:bool=true
input ratio:f32=1.78
input dolly:f32=0.0
output spin:f32=0.0
output elapsed:f32=0.0
on tick(dt){
  spin+=dt*0.4
  if !stopped { elapsed+=dt }
}
on view(_alpha){
  let center=vec2(720.0*ratio-115.0,156.0)
  if (chapter==0 || chapter==2) && ratio>1.46 {
    for i in 0..80 {
      let t=f32(i)*2.39996
      let y=(f32(i)+0.5)/40.0-1.0
      let r=sqrt(1.0-y*y)
      let depth=sin(t+spin)*r
      let p=vec2(cos(t+spin)*r,y)*(74.0+6.0*dolly)
      circle(center+p,1.0+0.96*depth,vec4(0.1,0.51,0.4,0.46+depth*0.24))
    }
  }
}
presentation {
  version:1, brand:"北岸制造   /   年度经营报告", subtitle:"2025 结算    ·    2026 预算    /    虚构数据",
  ledger:"ledger.json", background:#f6f5ef,accent:#007161,
  controls:{
    chapter:{bind:"index"},storyTime:{bind:"time"},stopped:{bind:"paused"},ratio:{bind:"aspect"},
    dolly:{min:0,max:1},rise:{label:"成本涨幅",unit:"%"}
  },
  objects:[{id:"camera",kind:"camera",controls:["dolly"]}],
  tracks:[{control:"dolly",clock:"story",keys:[[0,0],[40,1]]}],
  contracts:[
    {id:"pause",before:{paused:true},steps:[
      {action:"resume",ticks:15},
      {action:"pause",ticks:120,after:{time:"$unchanged","outputs.elapsed":"$unchanged"}}
    ]},
    {id:"calculation",before:{"totals.profit":"500"},invariant:{"totals.revenue":"1500"},steps:[
      {action:"save",key:"S0"},
      {action:"jump",key:"half",after:{"totals.h1Profit":"200"}},
      {action:"save",key:"S1"},
      {action:"set",changes:{rise:"20"},after:{"totals.profit":"380","totals.delta":"-120"}},
      {action:"restore",key:"S0"},
      {action:"fork",key:"alternative"},
      {action:"set",changes:{rise:"20"},after:{"totals.profit":"300","compare.base.profit":"500"}},
      {action:"set",changes:{rise:"10"},after:{"totals.profit":"400","compare.base.profit":"500"}},
      {action:"restore",key:"S1",ticks:5}
    ],after:{events:["budget","half"],"totals.profit":"500",chapter:"half",focus:"adjust"}}
  ],
  chapters:[
    {id:"budget",duration:10s,kicker:"01   /   全年预算",title:"预算利润同比增长 {totals.growth}%",
     body:"上年利润为 {totals.priorProfit} 万元。预算按区域和产品线编制，收入与成本同步分摊到上下半年。",
     set:{rise:"0",settled:false},nodes:[
       {id:"summary",kind:"group",layout:"row",nodes:[
         {id:"revenue",kind:"metric",label:"全年收入",path:"totals.revenue",unit:"万元"},
         {id:"cost",kind:"metric",label:"全年成本",path:"totals.cost",unit:"万元"},
         {id:"profit",kind:"metric",label:"全年利润",path:"totals.profit",unit:"万元",tone:"accent"}]},
       {id:"years",kind:"chart",type:"column",unit:"万元",series:[{key:"prior",label:"2025 实际",color:#9dabbb},{key:"budget",label:"2026 预算",color:#007161}],
         rows:[{key:"sales",label:"营业收入",prior:"{totals.priorRevenue}",budget:"{totals.revenue}"},
               {key:"outlay",label:"营业成本",prior:"{totals.priorCost}",budget:"{totals.cost}"},
               {key:"profit",label:"利润",prior:"{totals.priorProfit}",budget:"{totals.profit}"}]}
    ]},
    {id:"regions",duration:14s,kicker:"02   /   区域与产品",title:"利润来自哪里？",
     body:"双击柱形或选中后按回车，逐层查看区域和产品线。当前范围利润为 {totals.profit} 万元。",
     nodes:[
       {id:"distribution",kind:"chart",type:"column",group:"product",drill:["region","product"],measure:"profit",valueLabel:"利润",unit:"万元"},
       {id:"cuts",kind:"group",layout:"row",nodes:[
         {id:"east",kind:"action",label:"东区",action:"filter",value:{region:"东区"}},
         {id:"eastA",kind:"action",label:"东区 · A",action:"filter",value:{region:"东区",product:"A"}},
         {id:"all",kind:"action",label:"全公司",action:"filter",value:{}},
         {id:"line",kind:"action",label:"折线图",action:"object",key:"distribution",changes:{type:"line"}},
         {id:"column",kind:"action",label:"柱形图",action:"object",key:"distribution",changes:{type:"column"}}]}
     ]},
    {id:"half",duration:15s,kicker:"03   /   年中结算",title:"上半年已结算，下半年还能赚多少？",
     body:"上半年收入 {totals.h1Revenue} 万元，成本 {totals.h1Cost} 万元，利润 {totals.h1Profit} 万元。调节涨幅只影响下半年的预算成本。",
     set:{rise:"0",settled:true},clearFilter:true,focus:"adjust",nodes:[
       {id:"estimate",kind:"group",layout:"row",nodes:[
         {id:"remaining",kind:"metric",label:"下半年成本",path:"totals.h2Cost",unit:"万元"},
         {id:"profit",kind:"metric",label:"全年预计利润",path:"totals.profit",unit:"万元",tone:"accent"},
         {id:"delta",kind:"metric",label:"相对原预算",path:"totals.delta",unit:"万元"}]},
       {id:"adjust",kind:"control",control:"rise",label:"下半年成本涨幅",min:-10,max:40},
       {id:"h2",kind:"chart",type:"bar",valueLabel:"金额",unit:"万元",fields:[{key:"baseProfit",label:"原案利润"},{key:"profit",label:"预计利润"}]}
     ]},
    {id:"startYear",duration:12s,kicker:"04   /   改变年初假设",title:"如果从一月就涨价呢？",
     body:"从原始预算重新计算，两个半年度都承担成本变化。预计上半年利润 {totals.h1Profit} 万元，下半年利润 {totals.h2Profit} 万元。",
     set:{settled:false,rise:"20"},nodes:[
       {id:"fullResults",kind:"group",layout:"row",nodes:[
         {id:"cost",kind:"metric",label:"全年成本",path:"totals.cost",unit:"万元"},
         {id:"profit",kind:"metric",label:"全年利润",path:"totals.profit",unit:"万元",tone:"accent"},
         {id:"margin",kind:"metric",label:"利润率",path:"totals.margin",unit:"%"}]},
       {id:"adjust",kind:"control",control:"rise",label:"全年成本涨幅",min:-10,max:40},
       {id:"explain",kind:"text",text:"全年收入不变，成本按原预算乘以（1 + 涨幅）计算。每次调节都以原预算为起点。",tone:"note"}
     ]},
    {id:"compare",duration:18s,kicker:"05   /   方案对照",title:"保留原案，独立调整另一种方案",
      body:"先创建对照方案，再调节成本涨幅。原预算保留在主分支中，可随时复位。",
      set:{settled:false,rise:"0"},nodes:[
        {id:"compareValues",kind:"comparison",field:"profit",labels:{base:"原案利润 · 万元",target:"对照利润 · 万元",delta:"利润差额 · 万元"}},
        {id:"adjust",kind:"control",control:"rise",label:"全年成本涨幅",min:-10,max:40},
        {id:"choices",kind:"group",layout:"row",nodes:[
          {id:"fork",kind:"action",label:"创建涨本 20% 的方案",tone:"primary",actions:[{action:"save",key:"original"},{action:"fork",key:"plan"},{action:"set",changes:{rise:"20"}}]},
          {id:"return",kind:"action",label:"还原对照前状态",action:"restore",key:"original"},
          {id:"restart",kind:"action",label:"回到年初",action:"reset"}]}
      ]},
    {id:"methods",kicker:"06   /   核对口径",title:"同样的涨幅，起算月份决定影响范围",
     body:"年中调整只影响未结算的成本。全年重算会同步改写上半年和下半年的预测。",nodes:[
       {id:"audit",kind:"list",items:["利润按收入减成本计算，利润率以本期收入为分母。","上半年分摊 {values.firstShare}% 的收入与成本，其余计入下半年。","金额以万元表示，每行每半年度取到分，恰好一半时取偶数。","来源为内嵌的虚构经营预算，数据日期 2025 年 12 月 31 日。"]},
       {id:"restart",kind:"action",label:"还原原始预算",action:"reset"}]}
  ]
}
