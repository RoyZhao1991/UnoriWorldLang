use p from "std/transport"
struct Layer { index:f32, depth:f32 }

network ray(glass:Layer,water:Layer,end:f32) {
  fixed source=0.0
  fixed screen=end
  node joint
  link front(source,joint)=p.paraxial(glass.index,glass.depth)
  link rear(joint,screen)=p.paraxial(water.index,water.depth)
  solve joint,front
}

output hit:f32=0.0
output flux:f32=0.0
output status:i32=0
output residual:f32=0.0
on tick(_dt) {
  let r=ray(Layer{index:1.5,depth:2.0},Layer{index:1.33,depth:1.0},0.015625)
  hit=r.joint
  flux=r.front
  status=r.status
  residual=r.residual
}
