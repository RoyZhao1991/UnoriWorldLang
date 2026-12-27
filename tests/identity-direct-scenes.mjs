// A single BVH leaf keeps the authored order. Swapping its two middle
// placements changes the index map, without changing any count or endpoint.
export function cards(reorder=false){
  const item=(material,x)=>`place Card with ${material} at Transform{pos:vec3(${x},0.0,0.0),scale:vec3(0.43,0.61,0.12)} tint vec4(${x},0.0,0.0,1.0)`;
  const rows=[item('Paper',-2.25), item('Paper',-0.75), item('Film',0.75), item('Film',2.25)];
  if(reorder)[rows[1],rows[2]]=[rows[2],rows[1]];
  return `use f from "std/form"
uniform shift:f32=0.0
mesh Card {f.box(vec3(0.0),vec3(1.0),NO_ROTATION);displaced(0.4,0.01)}
material Paper display {
  displace(v){return vec3(0.0,v.tint.x*shift,0.0)}
  surface(f){return Surface{albedo:#d85619,normal:f.normal}}
}
material Film display blend {
  surface(f){return Surface{albedo:#3baedf,normal:f.normal,opacity:0.65+shift}}
}
world {
  ${rows.join('\n  ')}
}
on view(a){
  shift=0.1*a
  let x=if a<0.3 {0.0} else if a<0.6 {5.0} else if a<0.9 {-5.0} else {12.0}
  camera{eye:vec3(x,0.0,6.0),look:vec3(x,0.0,0.0),fov:0.927295218}
}`;
}
