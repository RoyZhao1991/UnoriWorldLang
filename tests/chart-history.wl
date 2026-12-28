program "采样与事件" {tick_rate:40hz}
input paused:bool=false
input reject:bool=false
input chosen:i32=0
output count:i32=0
output temp:f32=24.0
output sensor:vec3=vec3(1.0,2.0,3.0)

fn takeReading(){
  temp+=0.25
  if !reject{
    count+=1
    sensor=vec3(temp,2.0*temp,-temp)
    sample()
  }
}
on tick(_dt){if !paused {takeReading()}}
on key "KeyR" down {mark()}

presentation {
  chapters:[{id:"study",title:"温度记录",nodes:[
    {id:"trace",kind:"chart",type:"line",history:{record:"sample",every:250ms,count:5},
      series:["count","temp",{key:"probe",from:"outputs.sensor.1"}],
      select:{field:"count",control:"chosen"}},
    {id:"short",kind:"chart",type:"area",history:{record:"sample",every:2,count:3,nowLabel:"当前"},
      series:[{key:"thermometer",from:"outputs.temp"}]},
    {id:"clicks",kind:"chart",type:"column",history:{record:"mark",every:1,count:2},series:["count"]}
  ]}]
}
