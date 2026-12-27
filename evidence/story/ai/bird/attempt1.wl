program "候鸟环志站" {}
input chapter:i32=0

// 观测站的剪纸插图。暖色脚环与文字提示呼应。
fn songbird(p:vec2,s:f32) {
  let ink = vec4(#153D41,1.0)
  let bay = vec4(#217974,1.0)
  let reed = vec4(#72A998,1.0)
  let paper = vec4(#FFFCED,1.0)
  let amber = vec4(#EF7839,1.0)
  circle(p+vec2(0.0,-19.0)*s,180.0*s,vec4(#FBE6B2,1.0))
  circle(p+vec2(104.0,-124.0)*s,38.0*s,vec4(#FFC568,1.0))
  // 芦苇、枝杈
  for i in 0..3 {
    let shift = f32(i)*31.0
    let tip = p + vec2(-216.0+shift,2.0-shift*1.55)*s
    let root = p + vec2(-124.0,145.0)*s
    curve(root,root-vec2(14.0,50.0)*s,tip+vec2(19.0,46.0)*s,tip,3.0*s,reed)
    line(tip,tip+vec2(9.0,25.0)*s,13.0*s,reed)
  }
  curve(p+vec2(-205.0,154.0)*s,p+vec2(-40.0,128.0)*s,p+vec2(38.0,164.0)*s,p+vec2(208.0,114.0)*s,12.0*s,ink)
  curve(p+vec2(107.0,138.0)*s,p+vec2(140.0,112.0)*s,p+vec2(143.0,88.0)*s,p+vec2(162.0,72.0)*s,6.0*s,ink)
  line(p+vec2(156.0,78.0)*s,p+vec2(185.0,57.0)*s,19.0*s,bay)
  line(p+vec2(148.0,86.0)*s,p+vec2(151.0,52.0)*s,12.0*s,reed)
  // 足趾、跗跖、脚环
  for j in 0..2 {
    let base = p + vec2(-39.0+f32(j)*57.0,140.0)*s
    line(base,base+vec2(16.0,-87.0)*s,7.0*s,ink)
    line(base,base+vec2(20.0,0.0)*s,7.0*s,ink)
    line(base,base+vec2(-13.0,5.0)*s,6.0*s,ink)
  }
  line(p+vec2(26.0,102.0)*s,p+vec2(23.0,120.0)*s,20.0*s,ink)
  line(p+vec2(26.0,104.0)*s,p+vec2(23.0,118.0)*s,16.0*s,amber)
  line(p+vec2(22.0,105.0)*s,p+vec2(20.0,115.0)*s,3.0*s,paper)
  // 尾羽、胸腹、头与喙
  line(p+vec2(-69.0,16.0)*s,p+vec2(-175.0,85.0)*s,24.0*s,ink)
  line(p+vec2(-72.0,30.0)*s,p+vec2(-136.0,102.0)*s,19.0*s,bay)
  circle(p+vec2(-2.0,1.0)*s,89.0*s,ink)
  circle(p+vec2(4.0,8.0)*s,80.0*s,paper)
  line(p+vec2(90.0,-64.0)*s,p+vec2(144.0,-73.0)*s,10.0*s,ink)
  circle(p+vec2(51.0,-62.0)*s,61.0*s,ink)
  circle(p+vec2(59.0,-33.0)*s,39.0*s,amber)
  circle(p+vec2(75.0,-76.0)*s,14.0*s,paper)
  circle(p+vec2(77.0,-76.0)*s,9.0*s,ink)
  circle(p+vec2(80.0,-80.0)*s,3.0*s,paper)
  // 重叠的飞羽
  circle(p+vec2(-34.0,-10.0)*s,59.0*s,bay)
  for k in 0..3 {
    let feather = f32(k)
    let a = p + vec2(-36.0+feather*19.0,-27.0+feather*13.0)*s
    let b = p + vec2(-121.0+feather*20.0,40.0+feather*9.0)*s
    curve(a,a+vec2(-28.0,0.0)*s,b+vec2(27.0,-12.0)*s,b,21.0*s,bay)
    curve(a,a+vec2(-26.0,3.0)*s,b+vec2(26.0,-12.0)*s,b,4.0*s,reed)
  }
}

on view(_alpha) {
  let width = hud_size().x
  if chapter == 0 && width > 920.0 {
    songbird(vec2(width*0.754,363.0),min(width/1330.0,1.14))
  }
}

presentation {
  theme:"light",brand:"自然博物馆",subtitle:"家庭观鸟手记",
  foreground:#153D41,background:#FFFBF0,accent:#136B64,autoplay:false,
  controls:{
    chapter:{bind:"index"},
    count:{type:"i32",label:"所选时段记录数（只）",value:18,min:0,max:37,step:1}
  },
  ledger:{
    name:"候鸟观测模拟表",key:"key",
    source:{id:"simulated",version:1,asOf:"2026-12-27T00:00:00Z"},
    columns:{key:{type:"text"},label:{type:"text"},value:{type:"integer"}},
    rows:[
      {key:"dawn",label:"清晨",value:"18"},
      {key:"noon",label:"午间",value:"7"},
      {key:"dusk",label:"黄昏",value:"12"}
    ],
    params:{days:{type:"integer",value:"3",min:1,max:7,step:1}},
    formulas:{estimate:{type:"integer",expr:["*","value","days"]}}
  },
  chapters:[
    {id:"opening",label:"认脚环",title:"候鸟环志站",layout:"feature",duration:15s,wait:true,
     kicker:"模拟观测数据",
     body:"明年再见，怎么认出同一只鸟？",
     nodes:[
       {id:"band",kind:"text",text:"脚环上有独一无二的编号。对照上次的记录，就能认出这位老朋友。"},
       {id:"visit",kind:"action",tone:"primary",label:"翻开观测记录",action:"next"}
     ]},
    {id:"records",label:"看记录",title:"什么时候鸟最多？",duration:25s,wait:true,
     body:"当日合计 {totals.value} 只。点一点柱子，看看各时段的记录。",
     nodes:[
       {id:"series",kind:"chart",type:"column",title:"当日记录数",unit:"只",
        series:[{key:"value",label:"观测记录",color:#217974}],
        rows:[
          {key:"dawn",label:"清晨",value:"18"},
          {key:"noon",label:"午间",value:"7"},
          {key:"dusk",label:"黄昏",value:"12"}
        ],
        select:{field:"value",control:"count"}},
       {kind:"text",id:"morning",if:"values.count",equals:18,text:"清晨记录了 {values.count} 只。",tone:"accent"},
       {kind:"text",id:"midday",if:"values.count",equals:7,text:"午间记录了 {values.count} 只。",tone:"accent"},
       {kind:"text",id:"evening",if:"values.count",equals:12,text:"黄昏记录了 {values.count} 只。",tone:"accent"}
     ]},
    {id:"forecast",label:"算一算",title:"再看几天？",duration:25s,wait:true,
     body:"做个简单假设，每天都和今天一样，记录 {totals.value} 只。",
     nodes:[
       {kind:"control",id:"slider",control:"days",min:1,max:7,step:1,label:"剩余观测天数（天）"},
       {kind:"metric",id:"prediction",label:"后续预计合计",path:"totals.estimate",unit:"只次",note:"同一只鸟在两天各记录一次，就算两只次。"},
       {kind:"action",id:"restart",tone:"primary",label:"回到开篇，重新观测",action:"reset"}
     ]}
  ],
  contracts:[
    {id:"dayTrip",before:{"values.count":18,"totals.value":"37","totals.estimate":"111"},
     steps:[
       {action:"next"},
       {action:"select",key:"noon",changes:{count:7},after:{"values.count":7}},
       {action:"next"},
       {action:"set",changes:{days:"1"},after:{"totals.estimate":"37"}},
       {action:"set",changes:{days:"7"},after:{"totals.estimate":"259"}},
       {action:"reset",after:{"values.count":18,"totals.estimate":"111"}}
     ]}
  ]
}
