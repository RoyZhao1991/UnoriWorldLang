// Indexed latitude/longitude spheres about the Y axis. Shared seam and
// one vertex at either pole. Normals use the mesh's smooth default.
pub fn append(center:vec3,radius:f32,sides:i32,bands:i32){
  require(radius>0.0 && sides>=3 && bands>=2,"sphere needs positive radius, >=3 sides and >=2 bands")
  let top=vert(center+vec3(0.0,radius,0.0))
  for j in 1..bands{
    let elevation=PI*f32(j)/f32(bands)
    let r=radius*sin(elevation)
    let y=radius*cos(elevation)
    for i in 0..sides{
      let a=TAU*f32(i)/f32(sides)
      vert(center+vec3(r*cos(a),y,r*sin(a)))
    }
  }
  let bottom=vert(center-vec3(0.0,radius,0.0))
  for i in 0..sides{
    let k=(i+1)%sides
    tri(top,top+1+k,top+1+i)
    for j in 0..bands-2{
      let row=top+1+j*sides
      quad(row+i,row+k,row+sides+k,row+sides+i)
    }
    tri(bottom-sides+i,bottom-sides+k,bottom)
  }
}
/// Unit sphere centred on the local origin, 2*sides*(bands-1) faces.
pub fn unit(sides:i32,bands:i32){append(vec3(0.0),1.0,sides,bands)}
