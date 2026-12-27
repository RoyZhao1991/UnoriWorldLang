// Data exceeds f32's exact integer range. Flags retain all 32 bits.
// Two independent visibility tests: zero radius (slot 3), zero opacity (slot 4).
program "02.06  Slot properties" { tick_rate:60hz }
universe { adaptive:false }
cloud { count:5, baseId:1201, positions:"points", colors:"rgba", radii:"widths",
        data:"payload", flags:"categories", life:0.5, loop:true }
storage points:[vec4;5]
storage rgba:[vec4;5]
storage widths:[f32;5]
storage payload:[i32;5]
storage categories:[i32;5]
compute placePoint(i) start -> points {return vec4(f32(i)-2.0,0.0,0.0,1.0)}
compute colorPoint(i) start -> rgba {
  return vec4(0.25*f32(i),0.5,0.95,if i==4{0.0}else{1.0})
}
compute radiusPoint(i) start -> widths {return if i==3{0.0}else{3.0+2.0*f32(i)}}
compute labelPoint(i) start -> payload {return 16777217+i}
compute flagPoint(i) start -> categories {return if i==2{-1}else{i+1}}
compute revisePoint(i) tick -> payload {return payload[i]+10}
compute widenPoint(i) tick -> widths {return if i==3{0.0}else{widths[i]+0.0625}}
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0),near:0.05,range:100.0,fov:90deg}}
