// WorldLang mesh deformation. Sparse morphs in bind space precede skinning.
// Each palette row is the offset of a 3x4 affine matrix, in float words.
@group(0) @binding(SKIN_DATA) var<storage,read> influence:array<u32>;
@group(0) @binding(SKIN_POSE) var<storage,read> palette:array<f32>;
fn delta3(p:u32)->vec3f {
  return bitcast<vec3f>(vec3u(influence[p],influence[p+1u],influence[p+2u]));
}
fn paletteRow(p:u32)->vec4f {
  return vec4f(palette[p],palette[p+1u],palette[p+2u],palette[p+3u]);
}
fn deform(id:u32,position:vec3f,normal:vec3f)->mat2x3f {
  let start=influence[id];let counts=influence[id+1u];
  let end=start+(counts&65535u)*2u;
  var p=position;var n=normal;
  for(var t=end;t<end+7u*(counts>>16u);t+=7u) {
    let w=palette[influence[t]];
    p+=delta3(t+1u)*w;
    n+=delta3(t+4u)*w;
  }
  var a=vec4f(0.0);var b=vec4f(0.0);var c=vec4f(0.0);
  for(var i=start;i<end;i+=2u){
    let j=influence[i];let w=bitcast<f32>(influence[i+1u]);
    a+=paletteRow(j)*w;b+=paletteRow(j+4u)*w;c+=paletteRow(j+8u)*w;
  }
  let q=vec4f(p,1.0);
  let cofactor=mat3x3f(cross(b.xyz,c.xyz),cross(c.xyz,a.xyz),cross(a.xyz,b.xyz));
  let direction=n*cofactor;
  let fallback=vec3f(dot(a.xyz,n),dot(b.xyz,n),dot(c.xyz,n));
  return mat2x3f(vec3f(dot(a,q),dot(b,q),dot(c,q)),select(fallback,direction,dot(direction,direction)>1e-10));
}
