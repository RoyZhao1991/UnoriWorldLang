// Two runs in one node. Only the letter changes face across chapters.
// The counter has a fixed face, tabular cells and the same input history.
use stock from "std/stock"
program "字与数" {tick_rate:60hz}
universe {adaptive:false}
@choices("形","序","光","热","流","合") @keys("KeyD","KeyA") output option:i32=0
output degree:i32=24
imprint letters[12288] from "reading.caption" morph 480ms profile field 768
imprint numbers[12288] from "reading.value" morph 480ms profile field 768
presentation {
  theme:"dark",font:"Unori Sans 02",autoplay:false,
  fonts:[{family:"Unori Sans 02",weight:500,src:"fonts/UnoriSans02-B.woff2"},
         {family:"Unori Sans 02",weight:550,src:"fonts/UnoriSans02-C.woff2"}],
  chapters:[
    {id:"first",title:"字与数",nodes:[
      {id:"reading",kind:"text",rich:[
        {id:"caption",text:"{outputs.option.label}",font:"Unori Sans 02",weight:500},
        {text:"   "},
        {id:"value",text:"{outputs.degree}",font:"Unori Sans 02",weight:550,reserveDigits:2}
      ]}
    ]},
    {id:"second",title:"字与数",nodes:[
      {id:"reading",kind:"text",rich:[
        {id:"caption",text:"{outputs.option.label}",font:"Unori Sans 02",weight:550},
        {text:"   "},
        {id:"value",text:"{outputs.degree}",font:"Unori Sans 02",weight:550,reserveDigits:2}
      ]}
    ]}
  ]
}
on tick(dt){
  degree=24+option
}
uniform upper:vec2=vec2(1.0)
uniform lower:vec2=vec2(1.0)
uniform press:vec2=vec2(0.0)
material Stamp two_sided{
  surface(f){
    let a=sample_field(letters_field,768,(f.world.xy-vec2(0.0,2.15))/upper+vec2(0.5))
    let b=sample_field(numbers_field,768,(f.world.xy+vec2(0.0,2.15))/lower+vec2(0.5))
    let ratio=smoothstep(-0.01,0.01,-f.world.y)
    let edge=mix(a,b,ratio)
    let d=edge.z*mix(upper.y,lower.y,ratio)
    let alpha=clamp(0.5+d/max(0.00001,f.pixelSpan),0.0,1.0)
    let activated=mix(press.x,press.y,ratio)
    let bevel=1.0-smoothstep(0.0,0.045,d)
    let normal=normalize(vec3(vec2(edge.x,-edge.y)*bevel,1.0))
    let shade=mix(#ffc47e,#aeefeb,ratio)
    return Surface{opacity:mix(1.0,alpha,activated),albedo:shade,normal:normal,rough:0.24,metal:0.86,glow:shade*0.21}
  }
}
sky(d,lighting){
  return mix(#101725,#25334a,0.5+0.5*d.y)
}
on view(alpha){
  camera{eye:vec3(0.0,0.0,20.0),look:vec3(0.0),fov:28.072487deg,near:0.08,range:80.0}
  sun{dir:normalize(vec3(0.44,0.72,0.67)),color:vec3(1.97),ambient:0.83}
  grade{bloom:0.16,exposure:1.02,vignette:0.19}
  press=vec2(smoothstep(0.83,1.0,letters_progress),smoothstep(0.83,1.0,numbers_progress))
  if letters_status==1{
    let aspect=letters_box.z*16.0/(9.0*letters_box.w)
    let height=min(3.90,15.0/aspect)
    upper=vec2(height*aspect,-height)
    for i in 0..12288{
      let xy=(letters[i].xy-vec2(0.5))*upper+vec2(0.0,2.15)
      let pitch=letters_profile[i].w*height*1.42
      draw stock.Block with Stamp at transform(vec3(xy,0.0),NO_ROTATION,vec3(pitch,pitch,0.02))
    }
  }
  if numbers_status==1{
    let aspect=numbers_box.z*16.0/(9.0*numbers_box.w)
    let height=min(3.90,15.0/aspect)
    lower=vec2(height*aspect,-height)
    for i in 0..12288{
      let xy=(numbers[i].xy-vec2(0.5))*lower-vec2(0.0,2.15)
      let pitch=numbers_profile[i].w*height*1.42
      draw stock.Block with Stamp at transform(vec3(xy,0.0),NO_ROTATION,vec3(pitch,pitch,0.02))
    }
  }
}
