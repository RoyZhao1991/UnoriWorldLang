program "简报" {}
input amount:i32=123
on view(_a){
  let size = hud_size()
  if size.x < 540.0 {
    text(vec2(24.0,218.0),38.0,vec4(1.0),LEFT,"季度复盘")
    text(vec2(24.0,302.0),19.0,vec4(1.0),LEFT,"收入 {amount} 万元")
  } else {
    text(vec2(120.0,218.0),52.0,vec4(1.0),LEFT,"季度复盘")
    text(vec2(120.0,345.0),30.0,vec4(1.0),LEFT,"收入 {amount} 万元")
  }
}
