program "简报" {}
input amount:i32=123
on view(_a){
  let w = hud_size().x
  if w < 500.0 {
    let mid = w * 0.5
    text(vec2(mid,218.0),40.0,vec4(1.0),CENTER,"季度复盘")
    text(vec2(mid,322.0),20.0,vec4(1.0),CENTER,"收入 {amount} 万元")
  } else {
    text(vec2(120.0,218.0),52.0,vec4(1.0),LEFT,"季度复盘")
    text(vec2(120.0,345.0),30.0,vec4(1.0),LEFT,"收入 {amount} 万元")
  }
}
