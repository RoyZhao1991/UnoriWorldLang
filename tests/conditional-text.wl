// The alternate captions share one text command and one set of coordinates.
state live:bool=true
state fifth:bool=false
state k:f32=0.5

on key "KeyM" down {fifth=!fifth}
on key "Space" down {live=!live}

on tick(_dt){
  print(if live {"{fifth?五次:三次} · k={k:.3}"} else {"暂停 / Hold"})
}

on view(_alpha){
  text(vec2(32.0,36.0),22.0,vec4(1.0),LEFT,
    "{fifth?五次:三次}  {live?运行:暂停}  k={k:.3}{k>=1.0? MAX:}")
}
