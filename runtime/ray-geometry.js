// Secondary geometry follows authored placements, including culled objects.
// Use source LOD 0, independent of camera detail and GPU buffer relocation.
export function instanceRays(meta,sections,f32,i32,count,skin/*residerays:start*/,pages/*residerays:end*//*patchrays:start*/,patchSources/*patchrays:end*/){/*residerays:start*/
  // Opted-in mesh regions use the level pinned by geometryPages. A
  // missing fine page has zeroed indices, never usable as triangles.
  if(meta.rayResidency&&!pages)throw Error('Missing secondary geometry residency');
  if(pages)pages.used.fill(0);/*residerays:end*/
  const L=meta.layout,start=L.insts.addr>>2,base=L.ray_colors.addr>>2;
  const I=meta.indexFormat==='uint16'?Uint16Array:Uint32Array;
  const indices=new I(sections.indices),points=new Float32Array(sections.vertices);
  const cap=meta.cinema.rayTriangles??8192,objects=[];
  let total=0,posed,lastMesh,size=0;
  for(let i=0;i<count;i++){
    const c=base+4*i;
    if(!f32[c+3])continue;
    const k=start+16*i,batch=meta.batches[i32[k+3]],mesh=meta.meshes[batch.mesh];
    const [first,n]=mesh.lods[/*residerays:start*/pages?.levels[batch.mesh]??/*residerays:end*/0];/*residerays:start*/
    if(pages)pages.used[batch.mesh]=1;
    // Reserve full capacity even when rendering the fallback.
    /*residerays:end*/
    total+=/*residerays:start*/pages?mesh.lods[0][1]/3:/*residerays:end*/n/3;
    if(total>cap)throw RangeError('Secondary geometry requires at least '+total+' triangles, cinema.rayTriangles limit '+cap);
    const useMaterial=f32[c+3]===2;
    const radiance=useMaterial?[0,0,0]:[f32[c],f32[c+1],f32[c+2]];
    /*patchrays:start*/const patch=mesh.grids?patchSources?.get(batch.mesh):null;
    if(mesh.grids&&!patch)throw Error('Missing secondary patch grid '+batch.mesh);
    /*patchrays:end*/const corners=/*patchrays:start*/patch?.indices??/*patchrays:end*/indices.subarray(first,first+n);
    // Adjacent instances often share an indexed mesh. Recompute on
    // every traversal so replacing the LOD data cannot leave stale limits.
    if(mesh!==lastMesh){
      size=0;lastMesh=mesh;
      for(let j=0;j<corners.length;j++)size=Math.max(size,corners[j]+1);
    }
    let shape;/*volume:start*/
    const precise=useMaterial&&!!meta.cinema.rayMediumDepth&&!!meta.materials[batch.mat].medium;/*volume:end*/
    if(mesh.rig!=null){
      if(!skin?.palette||!sections.skin?.byteLength)
        throw Error('Secondary mesh needs skin weights and an updated pose palette');
      // Instances of the same mesh share the authored bone and morph
      // channels. Reuse their deformed vertices only for this traversal.
      posed??=new Map();
      shape=posed.get(/*volume:start*/precise?~mesh.rig:/*volume:end*/mesh.rig);
      if(!shape||(useMaterial&&!shape.normals)){
        shape=deformVertices(mesh,size,points,sections.skin,skin.palette,useMaterial/*volume:start*/,precise/*volume:end*/);
        posed.set(/*volume:start*/precise?~mesh.rig:/*volume:end*/mesh.rig,shape);
      }
    }
    const positions=new Float32Array(3*size);
    const a=f32[k+4],b=f32[k+5],d=f32[k+6],s=f32[k+7];
    const sx=f32[k+8],sy=f32[k+9],sz=f32[k+10],tx=f32[k],ty=f32[k+1],tz=f32[k+2];
    const src=shape?.positions??/*patchrays:start*/patch?.points??/*patchrays:end*/points,stride=shape?3:8,offset=shape?0:8*mesh.base;
    for(let j=0;j<size;j++){
      const p=offset+j*stride;
      const x=src[p]*sx,y=src[p+1]*sy,z=src[p+2]*sz;
      const u=2*(b*z-d*y),v=2*(d*x-a*z),w=2*(a*y-b*x);
      positions[3*j]=tx+x+s*u+b*w-d*v;
      positions[3*j+1]=ty+y+s*v+d*u-a*w;
      positions[3*j+2]=tz+z+s*w+a*v-b*u;
    }
    const object={positions,indices:corners,radiance};/*pageplans:start*/
    if(pages)object.pose=i32.subarray(k,k+11);/*pageplans:end*/
    if(useMaterial){
      object.material=batch.mat;/*volume:start*/
      if(meta.cinema.rayMediumDepth)object.volume=sx*sy*sz<0?-f32[c]:f32[c];/*volume:end*/
      object.tint=[f32[k+12],f32[k+13],f32[k+14],f32[k+15]];
      object.attributes=secondaryAttributes(/*patchrays:start*/patch?.points??/*patchrays:end*/points,mesh.base,size,f32,k,shape?.normals/*patchrays:start*/??patch?.normals/*patchrays:end*//*volume:start*/,precise/*volume:end*/);
    }
    objects.push(object);
  }
  return objects;
}

// Mirror geometryPages.endpoint and vertex_base at LOD 0. The source
// section stores float32 UVs but the raster normal takes an octahedral
// snorm16x2 round trip. Normalize before adding any morph normal deltas.
function octNormal(points,p,out,k/*volume:start*/,precise/*volume:end*/){
  const nx=points[p+3],ny=points[p+4],nz=points[p+5],f=Math.fround;
  /*volume:start*/// Near the critical angle even a single snorm step can change which
  // side transmits. Keep the original float normals on these interfaces.
  if(precise){
    const inv=1/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1);
    out[k]=nx*inv;out[k+1]=ny*inv;out[k+2]=nz*inv;
    return;
  }
  /*volume:end*/const scale=32767/(Math.abs(nx)+Math.abs(ny)+Math.abs(nz)||1);
  const packedX=Math.round(nz>=0?nx*scale:(nx<0?-1:1)*(32767-Math.abs(ny)*scale));
  const packedY=Math.round(nz>=0?ny*scale:(ny<0?-1:1)*(32767-Math.abs(nx)*scale));
  const ox=f(packedX/32767),oy=f(packedY/32767)/*patchrays:start*/;
  decodeOct(ox,oy,out,k);
}

export function decodeOct(ox,oy,out,k){
  const f=Math.fround/*patchrays:end*/,z=f(f(1-Math.abs(ox))-Math.abs(oy));
  const fold=Math.min(0,z);
  const x=f(ox+(ox>=0?fold:-fold)),y=f(oy+(oy>=0?fold:-fold));
  const inv=1/Math.sqrt(x*x+y*y+z*z);
  out[k]=x*inv;out[k+1]=y*inv;out[k+2]=z*inv;
}

// Match deform() in rig.wgsl. Indices in the skin stream are absolute
// word offsets. Morph in bind space, then blend the 3x4 palette matrices.
function deformVertices(mesh,size,points,bytes,palette,withNormals/*volume:start*/,precise/*volume:end*/){
  const data=ArrayBuffer.isView(bytes)?new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4):new Uint32Array(bytes);
  const values=new Float32Array(data.buffer,data.byteOffset,data.length);
  const positions=new Float32Array(size*3),normals=withNormals?new Float32Array(size*3):null;
  const blend=new Float32Array(12),f=Math.fround;
  for(let j=0;j<size;j++){
    const offset=mesh.rig+2*j,p=(mesh.base+j)*8,k=j*3;
    const first=data[offset],counts=data[offset+1],end=first+2*(counts&65535);
    const stop=end+7*(counts>>>16);
    if(!(end>first)||stop>data.length)throw Error('Invalid secondary vertex influences');
    let x=points[p],y=points[p+1],z=points[p+2];
    if(normals)octNormal(points,p,normals,k/*volume:start*/,precise/*volume:end*/);
    for(let t=end;t<stop;t+=7){
      const weight=palette[data[t]];
      x=f(x+values[t+1]*weight);y=f(y+values[t+2]*weight);z=f(z+values[t+3]*weight);
      if(normals){
        normals[k]+=values[t+4]*weight;normals[k+1]+=values[t+5]*weight;normals[k+2]+=values[t+6]*weight;
      }
    }
    let m=palette,at=data[first];
    if(end!==first+2||values[first+1]!==1){
      blend.fill(0);
      for(let t=first;t<end;t+=2){
        const base=data[t],weight=values[t+1];
        for(let l=0;l<12;l++)blend[l]+=palette[base+l]*weight;
      }
      m=blend;at=0;
    }
    const a=m[at],b=m[at+1],c=m[at+2],d=m[at+4],e=m[at+5],g=m[at+6];
    const u=m[at+8],v=m[at+9],w=m[at+10];
    positions[k]=a*x+b*y+c*z+m[at+3];
    positions[k+1]=d*x+e*y+g*z+m[at+7];
    positions[k+2]=u*x+v*y+w*z+m[at+11];
    if(!normals)continue;
    // The cofactor transforms normals through a blended matrix, which
    // generally isn't a rotation. Preserve the shader's singular fallback.
    const nx=normals[k],ny=normals[k+1],nz=normals[k+2];
    const X=(e*w-g*v)*nx+(g*u-d*w)*ny+(d*v-e*u)*nz;
    const Y=(v*c-w*b)*nx+(w*a-u*c)*ny+(u*b-v*a)*nz;
    const Z=(b*g-c*e)*nx+(c*d-a*g)*ny+(a*e-b*d)*nz;
    if(X*X+Y*Y+Z*Z>1e-10){
      normals[k]=X;normals[k+1]=Y;normals[k+2]=Z;
    }else{
      normals[k]=a*nx+b*ny+c*nz;normals[k+1]=d*nx+e*ny+g*nz;normals[k+2]=u*nx+v*ny+w*nz;
    }
  }
  return {positions,normals};
}

function secondaryAttributes(points,base,size,inst,k,normals/*volume:start*/,precise/*volume:end*/){
  const out=new Float32Array(size*8);
  const inverse=s=>Math.sign(s)/Math.max(Math.abs(s),1e-5);
  const sx=inverse(inst[k+8]),sy=inverse(inst[k+9]),sz=inverse(inst[k+10]);
  const a=inst[k+4],b=inst[k+5],d=inst[k+6],s=inst[k+7];
  for(let j=0;j<size;j++){
    const p=(base+j)*8,r=j*8;
    if(!normals)octNormal(points,p,out,r+4/*volume:start*/,precise/*volume:end*/);
    const n=normals??out,start=normals?3*j:r+4;
    const x=n[start]*sx,y=n[start+1]*sy,z=n[start+2]*sz;
    const u=2*(b*z-d*y),v=2*(d*x-a*z),w=2*(a*y-b*x);
    const X=x+s*u+b*w-d*v,Y=y+s*v+d*u-a*w,Z=z+s*w+a*v-b*u;
    const inv=1/(Math.sqrt(X*X+Y*Y+Z*Z)||1);
    // vertex_base sets local and UV before deforming point and normal.
    out[r]=points[p];out[r+1]=points[p+1];out[r+2]=points[p+2];out[r+3]=points[p+6];
    out[r+4]=X*inv;out[r+5]=Y*inv;out[r+6]=Z*inv;out[r+7]=points[p+7];
  }
  return out;
}

// A ray corner consists of two packed vec4 values. Avoid allocating
// subarrays or re-checking the record width for every scalar.
function copyCorner(src,i,dst,j){
  dst[j]=src[i];dst[j+1]=src[i+1];dst[j+2]=src[i+2];dst[j+3]=src[i+3];
  dst[j+4]=src[i+4];dst[j+5]=src[i+5];dst[j+6]=src[i+6];dst[j+7]=src[i+7];
}

// Preserve each face's authored ordinal across spatial sorts. Leaf bounds
// are stored apart from the triangle edges, so cancellation in (b-a)+a
// cannot shrink the bounds. The cache owns no pointers into Wasm memory.
export function topologyCache(list,rows,corners,order,endpoints=false/*moving:start*/,motion/*moving:end*//*pageplans:start*/,savedLimit/*pageplans:end*/){
  /*moving:start*/// A different material may change which ancestors need a GPU refit.
  // Keep the original median topology only while every slot agrees.
  const materials=motion&&Int32Array.from(list,m=>m.material??-1);
  const points=motion?.points;
  /*moving:end*/const boxes=new Float32Array(order.length*6);
  const counts=list.map(m=>m.indices.length*(m.material==null?-1:1));
  function area(k){
    const x=rows[k+4]-rows[k],y=rows[k+5]-rows[k+1],z=rows[k+6]-rows[k+2];
    return x*y+x*z+y*z;
  }
  function cost(){
    let sum=0;
    for(let k=16;k<rows.length;k+=16)if(rows[k+15]===0)sum+=area(k);
    return sum;
  }
  // Large relative motion can separate triangles that used to be near
  // neighbours. Repartition on the next edit when traversal cost grows.
  const limit=/*pageplans:start*/savedLimit??/*pageplans:end*/cost()*1.7;
  let stale=false;
  function update(items){
    if(stale||items.length!==counts.length)return false;
    for(let i=0;i<items.length;i++){
      const m=items[i];
      /*moving:start*/if(materials&&(m.material??-1)!==materials[i])return false;
      /*moving:end*/if(m.offset!=null||m.indices.length*(m.material==null?-1:1)!==counts[i])return false;
    }
    let face=0/*moving:start*/,pos=0/*moving:end*/;
    for(const {positions:p,indices:index,material,tint,attributes,radiance/*volume:start*/,volume/*volume:end*/} of items){
      if(material==null&&!radiance.every(x=>Number.isFinite(x)&&x>=0&&x<=62000))
        throw RangeError('Invalid ray geometry or capacity exceeded');
      /*moving:start*/const moved=motion?.deform.movers.has(material);
      /*moving:end*/for(let j=0;j<index.length;j+=3,face++){
        const k=order[face],s=face*6;
        const ai=index[j],bi=index[j+1],ci=index[j+2];
        // Keep all nine endpoint coordinates in scalars. Min and max
        // propagate NaNs, so their strict bounds also reject bad indices.
        const ax=p[ai*3],ay=p[ai*3+1],az=p[ai*3+2];
        const bx=p[bi*3],by=p[bi*3+1],bz=p[bi*3+2];
        const cx=p[ci*3],cy=p[ci*3+1],cz=p[ci*3+2];
        const x0=Math.min(ax,bx,cx),x1=Math.max(ax,bx,cx);
        const y0=Math.min(ay,by,cy),y1=Math.max(ay,by,cy);
        const z0=Math.min(az,bz,cz),z1=Math.max(az,bz,cz);
        if(!(Math.min(x0,y0,z0)>-1e15&&Math.max(x1,y1,z1)<1e15))throw RangeError('Invalid vertex');
        rows[k]=ax;rows[k+1]=ay;rows[k+2]=az;
        if(endpoints){
          rows[k+4]=bx;rows[k+5]=by;rows[k+6]=bz;
          rows[k+8]=cx;rows[k+9]=cy;rows[k+10]=cz;
        }else{
          rows[k+4]=bx-ax;rows[k+5]=by-ay;rows[k+6]=bz-az;
          rows[k+8]=cx-ax;rows[k+9]=cy-ay;rows[k+10]=cz-az;
        }
        boxes[s]=x0;boxes[s+1]=y0;boxes[s+2]=z0;
        boxes[s+3]=x1;boxes[s+4]=y1;boxes[s+5]=z1;
        if(material==null){
          rows[k+12]=radiance[0];rows[k+13]=radiance[1];rows[k+14]=radiance[2];
        }else{
          rows[k+12]=material;/*volume:start*/
          rows[k+14]=volume??0;/*volume:end*/
          /*moving:start*/if(moved){
            // Feed moveFaces the original positions, including endpoints
            // that cannot be recovered exactly from rounded edge vectors.
            points[pos]=ax;points[pos+1]=ay;points[pos+2]=az;points[pos+3]=k/16;
            points[pos+4]=bx;points[pos+5]=by;points[pos+6]=bz;points[pos+7]=material;
            points[pos+8]=cx;points[pos+9]=cy;points[pos+10]=cz;points[pos+11]=rows[k+13];
            pos+=12;
          }
          /*moving:end*/const start=rows[k+13]*/*moving:start*/(motion?motion.faceWords:/*moving:end*/28/*moving:start*/)/*moving:end*/;
          copyCorner(attributes,ai*8,corners,start);
          copyCorner(attributes,bi*8,corners,start+8);
          copyCorner(attributes,ci*8,corners,start+16);
          corners[start+24]=tint[0];corners[start+25]=tint[1];
          corners[start+26]=tint[2];corners[start+27]=tint[3];
        }
      }
    }
    // Children always follow their parent in the flattened preorder.
    let sum=0;
    for(let k=rows.length-16;k>=16;k-=16){
      if(rows[k+15]!==0)continue;
      const left=k+16,leaf=rows[left+15]!==0;
      const right=leaf?left+16:rows[left+3]*16,other=rows[right+15]!==0;
      const a=leaf?boxes:rows,b=other?boxes:rows;
      const i=leaf?rows[left+3]*6:left,j=other?rows[right+3]*6:right;
      const u=i+(leaf?3:4),v=j+(other?3:4);
      const x0=Math.min(a[i],b[j]),x1=Math.max(a[u],b[v]);
      const y0=Math.min(a[i+1],b[j+1]),y1=Math.max(a[u+1],b[v+1]);
      const z0=Math.min(a[i+2],b[j+2]),z1=Math.max(a[u+2],b[v+2]);
      rows[k]=x0;rows[k+1]=y0;rows[k+2]=z0;
      rows[k+4]=x1;rows[k+5]=y1;rows[k+6]=z1;
      // The bounds already come from f32 storage. Reuse them for the
      // same surface-area estimate without reloading the parent.
      const x=x1-x0,y=y1-y0,z=z1-z0;
      sum+=x*y+x*z+y*z;
    }
    stale=sum>limit;/*moving:start*/
    if(points?.length)motion.deform.refresh(points);/*moving:end*/
    return true;
  }
  return {update,rows,corners,/*pageplans:start*/limit,/*pageplans:end*/bytes:boxes.byteLength+order.byteLength+rows.byteLength+(corners?.byteLength??0)/*moving:start*/+(materials?.byteLength??0)+(points?.byteLength??0)/*moving:end*/};
}
