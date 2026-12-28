// Deliberate near-coincidence. Input changes reverse the vertical order.
input aspect:f32=1.77778
input anchorX:f32=0.54
input anchorY:f32=0.43
input value:f32=9.9
input picked:f32=0.0
input space:f32=0.62
input startX:f32=0.67
output middlePoint:vec2=vec2(0.60,0.435)
output lowPoint:vec2=vec2(0.56,0.44)
output point:vec2=vec2(0.54,0.43)
output band:vec4=vec4(0.67,0.14,0.28,0.62)
output reading:f32=9.9
presentation {
  version:1,lang:"zh-CN",theme:"dark",background:#07142a,autoplay:true,
  controls:{aspect:{bind:"aspect"}},
  chapters:[
    {id:"near",title:"观测站",layout:"feature",
      callouts:{east:{side:"right",bounds:"outputs.band",gap:8}},
      nodes:[
        {id:"bars",kind:"chart",type:"column",duration:0,unit:"°C",format:{decimals:1},
          select:{field:"value",control:"picked"},rows:[
            {key:"up",label:"上游",value:"{outputs.reading}"},
            {key:"mid",label:"中游",value:12},
            {key:"down",label:"下游",value:14}
          ]},
        {id:"station",kind:"text",color:#ffbd72,flow:{keepUnits:true},
          pin:{group:"east",at:"outputs.point",key:"up",chart:"bars"},
          rich:[{text:"上游 "},{id:"temp",text:"{outputs.reading}",format:{decimals:1,suffix:" °C"}}]},
        {id:"stationB",kind:"label",pin:{group:"east",at:"outputs.middlePoint",key:"mid"},text:"中游 12.0 °C"},
        {id:"stationC",kind:"text",pin:{group:"east",at:"outputs.lowPoint",key:"down"},text:"下游 14.0 °C"}
      ]
    },
    {id:"west",title:"流向",layout:"stage",
      callouts:{west:{side:"left",bounds:[0.05,0.14,0.39,0.66]}},
      nodes:[
        {id:"leftOne",kind:"text",pin:{group:"west",at:[0.70,0.54],key:"up"},text:"河流观测  Water"},
        {id:"leftTwo",kind:"text",pin:{group:"west",at:[0.58,0.54]},text:"河流観測  川の水位"}
      ]
    },
    {id:"last",title:"结束"}
  ]
}
fn update(){
  if aspect<1.0{
    point=vec2(0.19,0.26+anchorY)
    middlePoint=vec2(0.33,0.695)
    lowPoint=vec2(0.25,0.70)
    band=vec4(0.47,0.58,0.48,0.26)
  }else{
    point=vec2(anchorX,anchorY)
    middlePoint=vec2(0.60,0.435)
    lowPoint=vec2(0.56,0.44)
    band=vec4(startX,0.14,0.28,space)
  }
  reading=value
}
on start {update()}
on tick(_dt){update()}
