// Secondary geometry follows authored placements, including culled objects.
// Use source LOD 0, independent of camera detail and GPU buffer relocation.
export function instanceRays(meta,sections,f32,i32,count){
  const L=meta.layout,start=L.insts.addr>>2,base=L.ray_colors.addr>>2;
  const I=meta.indexFormat==='uint16'?Uint16Array:Uint32Array;
  const indices=new I(sections.indices),points=new Float32Array(sections.vertices);
  const cap=meta.cinema.rayTriangles??8192,objects=[];
  let total=0;
  for(let i=0;i<count;i++){
    const c=base+4*i;
    if(!f32[c+3])continue;
    const k=start+16*i,mesh=meta.meshes[meta.batches[i32[k+3]].mesh];
    const [first,n]=mesh.lods[0];
    total+=n/3;
    if(total>cap)throw RangeError('Secondary geometry requires at least '+total+' triangles, cinema.rayTriangles limit '+cap);
    const radiance=Array.from(f32.subarray(c,c+3));
    const corners=indices.subarray(first,first+n);
    let size=0;
    for(const j of corners)size=Math.max(size,j+1);
    const positions=new Float32Array(3*size);
    const a=f32[k+4],b=f32[k+5],d=f32[k+6],s=f32[k+7];
    for(let j=0;j<size;j++){
      const p=(mesh.base+j)*8;
      const x=points[p]*f32[k+8],y=points[p+1]*f32[k+9],z=points[p+2]*f32[k+10];
      const u=2*(b*z-d*y),v=2*(d*x-a*z),w=2*(a*y-b*x);
      positions[3*j]=f32[k]+x+s*u+b*w-d*v;
      positions[3*j+1]=f32[k+1]+y+s*v+d*u-a*w;
      positions[3*j+2]=f32[k+2]+z+s*w+a*v-b*u;
    }
    objects.push({positions,indices:corners,radiance});
  }
  return objects;
}
