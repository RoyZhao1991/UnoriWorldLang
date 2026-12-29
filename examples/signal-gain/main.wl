// Two stages, one reading. Gain is applied only to the selected band.
program "频段均衡实验" {tick_rate:60hz}
@choices("低频","中频","高频") @keys("ArrowRight","ArrowLeft") @reset("Digit0") output band:i32=1
@range(-6,6,1) @keys("ArrowUp","ArrowDown") @reset("Digit0") output gain:i32=0
input trim:i32=0
output level:i32=0
output bass:i32=0
output voice:i32=0
output treble:i32=0
on tick(dt){
  level=trim+gain
  bass=trim+if band==0 {gain} else {0}
  voice=trim+if band==1 {gain} else {0}
  treble=trim+if band==2 {gain} else {0}
}
presentation {
  theme:"dark",brand:"UNORI    /    信号实验室",accent:#8ceac1,background:#101a24,
  foreground:#f0f7fa,autoplay:false,
  controls:{trim:{label:"全频增益",min:-3,max:3,unit:" dB"}},
  chapters:[
    {id:"mix",title:"分频调节",layout:"split",kicker:"01    /    频段选择",body:"选一个频段试一试。滑杆改变全部频段，方向键只改变选中频段的增益。",nodes:[
      {id:"reading",kind:"text",text:"{outputs.band.label}  ·  {outputs.level} dB"},
      {id:"adjust",kind:"control",control:"trim"},
      {id:"bands",kind:"chart",type:"bar",duration:0,unit:"dB",fields:[
        {key:"bass",label:"低频",path:"outputs.bass"},
        {key:"voice",label:"中频",path:"outputs.voice"},
        {key:"treble",label:"高频",path:"outputs.treble"}]},
      {id:"guide",kind:"text",text:"{outputs.band.keys} 选频段，{outputs.gain.keys} 调增益。按 {outputs.gain.reset} 复位。"}]},
    {id:"result",title:"输出增益",layout:"split",kicker:"02    /    增益叠加",body:"全频和当前频段的增益以分贝为单位相加。",nodes:[
      {id:"sum",kind:"text",text:"{outputs.band.label}增益  ·  {values.trim} dB + ({outputs.gain} dB) = {outputs.level} dB"}]}
  ]
}
