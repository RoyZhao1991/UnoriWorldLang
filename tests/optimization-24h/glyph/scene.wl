// Shared, sampled glyph surface. The two chapters bind the same text and
// use different embedded outlines. The user can advance the label with D.
use stock from "std/stock"
program "双字重" {tick_rate:60hz}
universe {adaptive:false}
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
uniform span:vec2=vec2(1.0)
uniform settled:f32=0.0
material Brass two_sided{
  surface(f){
    let uv=(f.world.xy-vec2(1.25,0.0))/span+vec2(0.5)
    let edge=sample_field(letters_field,768,uv)
    let d= -edge.z*span.y
    let alpha=clamp(0.5+d/max(0.00001,f.pixelSpan),0.0,1.0)
    let bevel=1.0-smoothstep(0.0,0.09,d)
    let n=normalize(vec3(vec2(edge.x,-edge.y)*bevel,1.0))
    let y=f.world.y+0.27*f.world.x
    let albedo=mix(#96532d,#ffdfa7,0.5+0.5*sin(y))
    return Surface{opacity:mix(1.0,alpha,settled),albedo:albedo,normal:n,rough:0.24,metal:0.86,glow:albedo*0.21}
  }
}
sky(d,lighting){
  return mix(#101725,#25334a,0.5+0.5*d.y)
}
on view(alpha){
  camera{eye:vec3(0.0,0.0,20.0),look:vec3(0.0),fov:28.072487deg,near:0.08,range:80.0}
  sun{dir:normalize(vec3(0.44,0.72,0.67)),color:vec3(1.97),ambient:0.83}
  grade{bloom:0.16,exposure:1.02,vignette:0.19}
  if letters_status==1{
    let aspect=letters_box.z*16.0/(9.0*letters_box.w)
    let height=min(8.0,12.5/aspect)
    span=vec2(height*aspect,-height)
    settled=smoothstep(0.83,1.0,letters_progress)
    for i in 0..12288{
      let xy=(letters[i].xy-vec2(0.5))*span+vec2(1.25,0.0)
      let pitch=letters_profile[i].w*height*1.42
      let z=(1.0-settled)*0.17*sin(3.0*xy.x+1.25*xy.y)
      draw stock.Block with Brass at transform(vec3(xy,z),NO_ROTATION,vec3(pitch,pitch,0.02))
    }
  }
}
