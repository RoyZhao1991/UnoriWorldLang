// Equal basenames and equal state names, different modules and dimensions.
// The two edited words are neighbours in the packed cell pool.
export const grids={
  'east/wave.wl':`state grid:[vec4;6]=[vec4(0.25);6]
pub fn read()->f32{return sample_field(grid,3,vec2(1.0)).w}
pub fn change(){grid[5].w=0.5}`,
  'west/wave.wl':`state grid:[vec4;4]=[vec4(0.75);4]
pub fn read()->f32{return sample_field(grid,2,vec2(0.0)).x}
pub fn change(){grid[0].x=0.125}`,
};
export const source=`use s from "std/stock"
use east from "east/wave.wl"
use west from "west/wave.wl"
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,reflectionBounces:2,rayTriangles:4,curve:"linear"}
on key "KeyE" down {east.change()}
on key "KeyW" down {west.change()}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}
}
material Card {
  varying(v){return vec4(east.read(),v.uv,1.0)}
  surface(f){
    let color=vec3(f.attr.x,west.read(),1.0-east.read())
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:color}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.0)) radiance vec3(0.0)
  place s.Panel with Card at transform(vec3(0.0,0.0,8.0),yaw(180deg),vec3(12.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.39479112}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}`;
