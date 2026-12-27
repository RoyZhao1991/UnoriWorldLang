program "墨禾活版印刷体验馆 · 印坊排期" {}
input chapter:i32=0

// 十字套准线
fn registerMark(p:vec2, ink:vec4, paper:vec4) {
  circle(p, 7.0, ink)
  circle(p, 5.5, paper)
  line(p - vec2(14.0,0.0),p + vec2(14.0,0.0),1.5,ink)
  line(p - vec2(0.0,14.0),p + vec2(0.0,14.0),1.5,ink)
}

// 活字侧面、字身、字面和字脚刻槽
fn sortBlock(p:vec2, face:vec4) {
  rect(p + vec2(4.0,10.0),vec2(118.0,119.0),vec4(#4c3326,0.18),3.0)
  rect(p,vec2(116.0,126.0),vec4(#52392b,1.0),2.0)
  rect(p + vec2(2.0,3.0),vec2(112.0,119.0),vec4(#ad8057,1.0),1.0)
  rect(p,vec2(116.0,116.0),face,2.0)
  rect(p + vec2(16.0,117.0),vec2(18.0,4.0),vec4(#52392b,1.0),1.5)
}

on view(_alpha) {
  let w = hud_size().x
  let paper = vec4(#f8f0de,1.0)
  let ink = vec4(#213631,1.0)
  let red = vec4(#ac3526,1.0)
  if chapter == 0 && w > 950.0 {
    let p = vec2(w * 0.754, 343.0)
    rect(p - vec2(171.0,178.0),vec2(342.0,356.0),ink,1.0)
    rect(p - vec2(169.0,176.0),vec2(338.0,352.0),paper,1.0)
    registerMark(p + vec2(-170.0,-177.0),red,paper)
    registerMark(p + vec2(170.0,-177.0),red,paper)
    registerMark(p + vec2(-170.0,177.0),red,paper)
    registerMark(p + vec2(170.0,177.0),red,paper)
    sortBlock(p + vec2(-119.0,-129.0),ink)
    sortBlock(p + vec2(3.0,-129.0),ink)
    sortBlock(p + vec2(-119.0,3.0),red)
    sortBlock(p + vec2(3.0,3.0),ink)
    text(p + vec2(-61.0,-114.0),86.0,paper,CENTER,"活")
    text(p + vec2(61.0,-114.0),86.0,paper,CENTER,"字")
    text(p + vec2(-61.0,18.0),86.0,paper,CENTER,"印")
    text(p + vec2(61.0,18.0),86.0,paper,CENTER,"刷")
    for i in 0..21 {
      let q = p + vec2(f32(i) * 11.0 - 110.0,-161.0)
      line(q,q + vec2(0.0,6.0 + f32(i % 5) * 1.5),1.5,ink)
    }
    line(p + vec2(-118.0,151.0),p + vec2(-43.0,151.0),1.5,ink)
    line(p + vec2(43.0,151.0),p + vec2(118.0,151.0),1.5,ink)
    text(p + vec2(0.0,142.0),16.0,red,CENTER,"初 印")
  }
}

presentation {
  theme:"light",background:#f8f0de,foreground:#213631,accent:#a12e20,
  font:"Songti SC, STSong, SimSun, serif",
  brand:"墨禾  ∙  活版印刷体验馆",subtitle:"手印小笺",autoplay:false,
  controls:{
    chapter:{bind:"index"},
    guests:{label:"体验人数（人）",min:1,max:5,step:1}
  },
  ledger:{
    name:"墨禾印坊假设排期",key:"edition",
    source:{id:"pressDemo",version:1,asOf:"2026-01-01T00:00:00Z"},
    columns:{
      edition:{type:"text"},
      am:{type:"integer",unit:"个"},pm:{type:"integer",unit:"个"},eve:{type:"integer",unit:"个"},
      price:{type:"integer",unit:"元",currency:"CNY"}
    },
    rows:[{edition:"sample",am:"2",pm:"5",eve:"3",price:"45"}],
    params:{guests:{type:"integer",min:"1",max:"5",value:"2"}},
    formulas:{
      leftSeats:{expr:["+",["+", "am","pm"],"eve"],scale:0},
      total:{expr:["*","price","guests"],scale:0}
    }
  },
  chapters:[
    {
      id:"welcome",kicker:"壹　／　入坊",title:"印坊排期",layout:"feature",wait:true,
      body:"每场 8 个席位。以下均为假设数据。",
      nodes:[
        {kind:"text",id:"craft",rich:[
          {text:" 拣字 ",background:#213631,color:#f8f0de,weight:700},
          {text:"　·　",color:#a12e20},
          {text:" 排版 ",background:#213631,color:#f8f0de,weight:700},
          {text:"　·　",color:#a12e20},
          {text:" 拓印 ",background:#a12e20,color:#f8f0de,weight:700}
        ]},
        {kind:"action",id:"seeShifts",action:"next",tone:"primary",label:"查看场次余位　→"}
      ]
    },
    {
      id:"shifts",kicker:"贰　／　选场",title:"三场余位",label:"场次余位",wait:true,
      body:"三场剩余合计 {totals.leftSeats} 个",
      nodes:[
        {kind:"chart",type:"bar",id:"seats",title:"各场剩余席位",unit:"个",
         series:[{key:"value",label:"余位",color:#a12e20}],
         rows:[{key:"am",label:"上午",value:"2"},{key:"pm",label:"下午",value:"5"},{key:"eve",label:"晚间",value:"3"}]},
        {kind:"action",id:"seeQuote",action:"next",tone:"primary",label:"计算体验费　→"}
      ]
    },
    {
      id:"quote",kicker:"叁　／　计价",title:"体验费用",wait:true,
      body:"单价 {totals.price} 元，按人数计费。",
      nodes:[
        {kind:"control",id:"guestSlider",control:"guests",label:"体验人数（人）",min:1,max:5,step:1},
        {kind:"metric",id:"amount",label:"总价",path:"totals.total",unit:"元"},
        {kind:"action",id:"startOver",action:"reset",label:"回到开篇，恢复默认人数"}
      ]
    }
  ],
  contracts:[{
    id:"quoteAndReset",
    before:{"values.chapter":0,"values.guests":"2","totals.total":"90"},
    invariant:{"totals.leftSeats":"10","totals.price":"45"},
    steps:[
      {action:"next",after:{"values.chapter":1}},
      {action:"next",after:{"values.chapter":2}},
      {action:"set",changes:{guests:"1"},after:{"totals.total":"45"}},
      {action:"set",changes:{guests:"3"},after:{"totals.total":"135"}},
      {action:"set",changes:{guests:"4"},after:{"totals.total":"180"}},
      {action:"set",changes:{guests:"5"},after:{"values.guests":"5","totals.total":"225"}},
      {action:"reset",after:{"values.chapter":0,"values.guests":"2","totals.total":"90"}}
    ]
  }]
}
