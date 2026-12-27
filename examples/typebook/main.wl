program "潮汐手记 · 河口观测站" {}
presentation {
  version:1, theme:"light", brand:"潮汐手记    /    TIDE NOTES",subtitle:"河口观测站   ·   第 06 期",
  font:"Tide SC, PingFang SC, Microsoft YaHei, sans-serif",background:#f8f5ed,foreground:#123938,accent:#96602b,
  fonts:[{family:"Tide SC",weight:400,src:"Tide.woff2"},{family:"Tide SC",weight:700,src:"TideBold.woff2"}],
  controls:{
    location:{type:"text",label:"站点",value:"南汊口"},
    june:{type:"i32",label:"六月潮差",min:90,max:230,value:184,unit:"厘米"}
  },
  chapters:[
    {id:"tide",title:"一座码头的两道水线",duration:12,layout:"split",
      kicker:"01    /    水位观测",
      body:"退潮后，桥墩露出一道深色的水印。把它和此刻的水面连起来，就能读出刚刚过去的潮汐。",
      nodes:[
        {id:"estuary",kind:"image",src:"estuary.svg",label:"一天内两次涨落的示意曲线"},
        {id:"flowing",kind:"text",size:1.02,flow:{leading:1.8,transition:0.35},
          rich:[{text:"{values.location}",weight:700,color:#985321},{text:"    /    "},{text:"Estuary Station",lang:"en",weight:700},{text:"    ·    Marée",lang:"fr",italic:true}]},
        {id:"site",kind:"control",control:"location"}
      ]
    },
    {id:"notes",title:"潮水怎样进入河口",duration:10,kicker:"02    /    现场记录",layout:"split",
      nodes:[
        {id:"fieldNotes",kind:"text",size:1.07,flow:{leading:1.9,columns:2,minColumn:12,avoid:[{side:"left",shape:"circle(49%)",width:84,height:84,background:#155952,color:#fff8df,label:"06",margin:12}]},
          rich:[{text:"{values.location}。",color:#8a4b21,weight:700},{text:"清晨六点，风停了。栈桥下的第一层石阶消失在水里，系在铁环上的缆绳慢慢绷直。半小时后，再来看，褐色的水草已经没入水中。\n\n"},{text:"At the river mouth, two high tides rarely rise to the same mark.",lang:"en",italic:true}]},
        {id:"poem",kind:"group",nodes:[
          {id:"couplet",kind:"text",size:1.32,vertical:true,weight:700,spacing:0.19,flow:{height:"6.5em",leading:2.05},text:"潮起没石阶\n舟行过浅滩",motion:{unit:"char",duration:0.7,stagger:0.08,from:{y:24,opacity:0}}},
          {id:"shore",kind:"text",spacing:0.14,color:#86501e,text:"THE WATERLINE    ·    潮痕",size:1.5,path:{viewBox:"0 0 560 70",d:"M 5 42 C 125 108 380 -38 555 38",offset:"50%",stroke:"#ded5ba",width:1}}
        ]}
      ]
    },
    {id:"data",title:"六月的潮差有多大？",duration:8,kicker:"03    /    观测月报",
      nodes:[
        {id:"finding",kind:"text",size:1.25,rich:[{text:"本月最大潮差为 "},
          {id:"reading",text:"{values.june}",weight:700,color:#a84c22,motion:{target:"months",key:"jun",delay:1.2,duration:1.8,from:{opacity:1},peak:1.65}},
          {text:" 厘米。拖动滑块，可比较不同假设。"}]},
        {id:"months",kind:"chart",type:"column",unit:"厘米",duration:0,
          rows:[{key:"jan",label:"一月",value:112},{key:"feb",label:"二月",value:129},{key:"mar",label:"三月",value:118},
            {key:"apr",label:"四月",value:143},{key:"may",label:"五月",value:151},{key:"jun",label:"六月",value:"{values.june}",color:#a84c22}]},
        {id:"range",kind:"control",control:"june"},{id:"source",kind:"text",tone:"note",text:"月度潮差为示范数据，单位为厘米。"}
      ]
    }
  ]
}
