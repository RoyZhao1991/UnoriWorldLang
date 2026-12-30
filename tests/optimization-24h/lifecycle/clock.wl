program "Visibility and input lifecycle" {tick_rate:60hz}
output steps:i32=0
output presses:i32=0
output releases:i32=0
output earned:i32=0
output drags:i32=0
output cancelled:i32=0
output clicks:i32=0
state running:bool=false
on key "KeyW" down {running=true;presses+=1}
on key "KeyW" up {running=false;releases+=1}
on pointer down(_p,_b){drags+=1}
on pointer up(_p,b){if b<0 {cancelled+=1} else {clicks+=1}}
on tick(_t){steps+=1;if running {earned+=1}}
on view(_a){text(vec2(20.0,60.0),30.0,vec4(1.0),LEFT,"世界时钟")}
