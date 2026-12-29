program "数字与文字" {tick_rate:60hz}
@choices("形","序","−12.50 °C","玻璃","HEAT 03","形态与秩序") @keys("KeyD","KeyA") output option:i32=0
imprint trace[4096] from "reading.caption" morph 300ms profile field 320
presentation {
  theme:"dark",font:"Unori Sans 02",autoplay:false,
  fonts:[{family:"Unori Sans 02",weight:500,src:"fonts/UnoriSans02-B.woff2"},
         {family:"Unori Sans 02",weight:550,src:"fonts/UnoriSans02-C.woff2"}],
  chapters:[{id:"display",title:"形态与秩序",nodes:[
    {id:"reading",kind:"text",rich:[{id:"caption",text:"{outputs.option.label}",font:"Unori Sans 02",weight:550}]}
  ]}]
}
