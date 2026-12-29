program "字形" {}
presentation {
  theme:"dark",font:"Unori Sans 02",autoplay:false,
  fonts:[
    {family:"Unori Sans 02",weight:500,src:"../form-order/fonts/UnoriSans02-B.woff2"},
    {family:"Unori Sans 02",weight:550,src:"../shore-power/fonts/UnoriSans02-C.woff2"},
    {family:"Unori Extra",weight:550,src:"../shore-power/fonts/UnoriSans02-C.woff2"}
  ],
  controls:{label:{type:"text",label:"文字",value:"形"}},
  chapters:[
    {id:"first",title:"字形",nodes:[
      {id:"plain",kind:"text",text:"{values.label}"},
      {id:"reading",kind:"text",rich:[
        {id:"caption",text:"{values.label}",weight:500},
        {id:"body",text:"光",weight:500},
        {id:"extra",text:"岸",weight:500,font:"\"Unori Sans 02\", Unori Extra"},
        {id:"system",text:"合",weight:500,font:"\"Unori Sans 02\", sans-serif"},
        {id:"accent",text:"é",weight:500}
      ]}
    ]},
    {id:"second",title:"字形",nodes:[
      {id:"plain",kind:"text",text:"{values.label}"},
      {id:"reading",kind:"text",rich:[
        {id:"caption",text:"{values.label}",weight:550},
        {id:"body",text:"光",weight:550},
        {id:"extra",text:"岸",weight:500,font:"\"Unori Sans 02\", Unori Extra"},
        {id:"system",text:"合",weight:550,font:"\"Unori Sans 02\", sans-serif"},
        {id:"accent",text:"é",weight:550}
      ]}
    ]}
  ]
}
