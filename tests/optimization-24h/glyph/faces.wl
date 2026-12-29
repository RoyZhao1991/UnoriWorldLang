program "字体与材质" {tick_rate:60hz}
@choices("形","序","−12.50 °C","玻璃","HEAT 03","形态与秩序") @keys("KeyD","KeyA") output option:i32=0
imprint letters[12288] from "reading.caption" morph 480ms profile field 768
presentation {
  theme:"dark",font:"Unori Sans 02",autoplay:false,
  fonts:[{family:"Unori Sans 02",weight:500,src:"fonts/UnoriSans02-B.woff2"},
         {family:"Unori Sans 02",weight:550,src:"fonts/UnoriSans02-C.woff2"}],
  chapters:[
    {id:"first",title:"形态与秩序",nodes:[
      {id:"reading",kind:"text",rich:[{id:"caption",text:"{outputs.option.label}",font:"Unori Sans 02",weight:500}]}
    ]},
    {id:"second",title:"形态与秩序",nodes:[
      {id:"reading",kind:"text",rich:[{id:"caption",text:"{outputs.option.label}",font:"Unori Sans 02",weight:550}]}
    ]}
  ]
}
