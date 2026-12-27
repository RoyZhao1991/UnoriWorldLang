program "简报" {}
input amount:i32=123
on view(_a){
  text(vec2(120.0,218.0),52.0,vec4(1.0),LEFT,"季度复盘")
  text(vec2(120.0,345.0),30.0,vec4(1.0),LEFT,"收入 {amount} 万元")
}
