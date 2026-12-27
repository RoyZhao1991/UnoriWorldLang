program "简报" {}
input amount:i32=123
on view(_a){
  let mid = hud_size().x * 0.5
  text(vec2(mid,218.0),52.0,vec4(1.0),CENTER,"季度复盘")
  text(vec2(mid,345.0),24.0,vec4(1.0),CENTER,"收入 {amount} 万元")
}
