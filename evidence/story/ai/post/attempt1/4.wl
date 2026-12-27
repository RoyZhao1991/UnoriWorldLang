program "简报" {}
input amount:i32=123
on view(_a){
  let width = hud_size().x
  if width < 500.0 {
    text(vec2(width * 0.5,218.0),42.0,vec4(1.0),CENTER,"季度复盘")
    text(vec2(width * 0.5,345.0),20.0,vec4(1.0),CENTER,"收入 {amount} 万元")
  } else {
    text(vec2(120.0,218.0),52.0,vec4(1.0),LEFT,"季度复盘")
    text(vec2(120.0,345.0),30.0,vec4(1.0),LEFT,"收入 {amount} 万元")
  }
}
