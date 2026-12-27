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
    const k=start+16*i,batch=meta.batches[i32[k+3]],mesh=meta.meshes[batch.mesh];
    const [first,n]=mesh.lods[0];
    total+=n/3;
    if(total>cap)throw RangeError('Secondary geometry requires at least '+total+' triangles, cinema.rayTriangles limit '+cap);
    const useMaterial=f32[c+3]===2;
    const radiance=useMaterial?[0,0,0]:Array.from(f32.subarray(c,c+3));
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
    const object={positions,indices:corners,radiance};
    if(useMaterial){
      object.material=batch.mat;
      object.tint=Array.from(f32.subarray(k+12,k+16));
      object.attributes=secondaryAttributes(points,mesh.base,size,f32,k);
    }
    objects.push(object);
  }
  return objects;
}

// Mirror geometryPages.endpoint and vertex_base at LOD 0. The source
// section stores float32 UVs but the raster normal takes an octahedral
// snorm16x2 round trip. Only material-bearing rigid meshes need this data.
function secondaryAttributes(points,base,size,inst,k){
  const out=new Float32Array(size*8),f=Math.fround;
  const inverse=s=>Math.sign(s)/Math.max(Math.abs(s),1e-5);
  const sx=inverse(inst[k+8]),sy=inverse(inst[k+9]),sz=inverse(inst[k+10]);
  const a=inst[k+4],b=inst[k+5],d=inst[k+6],s=inst[k+7];
  for(let j=0;j<size;j++){
    const p=(base+j)*8,r=j*8;
    const nx=points[p+3],ny=points[p+4],nz=points[p+5];
    const scale=32767/(Math.abs(nx)+Math.abs(ny)+Math.abs(nz)||1);
    const packedX=Math.round(nz>=0?nx*scale:(nx<0?-1:1)*(32767-Math.abs(ny)*scale));
    const packedY=Math.round(nz>=0?ny*scale:(ny<0?-1:1)*(32767-Math.abs(nx)*scale));
    const ox=f(packedX/32767),oy=f(packedY/32767),oz=f(f(1-Math.abs(ox))-Math.abs(oy));
    const fold=Math.min(0,oz);
    // The final normalization absorbs the initial length of oct_dir.
    const x=f(ox+(ox>=0?fold:-fold))*sx,y=f(oy+(oy>=0?fold:-fold))*sy,z=oz*sz;
    const u=2*(b*z-d*y),v=2*(d*x-a*z),w=2*(a*y-b*x);
    const X=x+s*u+b*w-d*v,Y=y+s*v+d*u-a*w,Z=z+s*w+a*v-b*u;
    const inv=1/(Math.sqrt(X*X+Y*Y+Z*Z)||1);
    out[r]=points[p];out[r+1]=points[p+1];out[r+2]=points[p+2];out[r+3]=points[p+6];
    out[r+4]=X*inv;out[r+5]=Y*inv;out[r+6]=Z*inv;out[r+7]=points[p+7];
  }
  return out;
}
