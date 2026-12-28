use p from "std/transport"
struct Layer { index:f32, depth:f32 }

network ray(water:Layer,air:Layer,glass:Layer,film:Layer,start:f32,end:f32) {
  fixed left=start
  fixed right=end
  node a
  node b
  node c
  link first(left,a)=p.paraxial(water.index,water.depth)
  link gap(a,b)=p.paraxial(air.index,air.depth)
  link pane(b,c)=p.paraxial(glass.index,glass.depth)
  link exit(c,right)=p.paraxial(film.index,film.depth)
  solve a,c,gap,exit
}

output near:f32=0.0
output far:f32=0.0
output interior:f32=0.0
output outgoing:f32=0.0
output status:i32=0
output residual:f32=0.0
on tick(_dt) {
  let water=Layer{index:1.33,depth:1.0}
  let air=Layer{index:1.0,depth:0.75}
  let glass=Layer{index:1.5,depth:2.0}
  let film=Layer{index:1.4,depth:0.25}
  let r=ray(water,air,glass,film,0.0078125,-0.015625)
  near=r.a
  far=r.c
  interior=r.gap
  outgoing=r.exit
  status=r.status
  residual=r.residual
}
