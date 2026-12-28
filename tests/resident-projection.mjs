// Independent silhouette reference for mirror-resident.wl at its initial pose.
// Use the complete, unencoded mesh sections, never the streamed indices, BVH,
// renderer transforms or the levels chosen by the runtime.
export function projectBadges(c,levels,width=640,height=360){
  const {meta,wasm}=c;
  if(meta.deltaPlanes||meta.residency?.length!==2||levels.length!==2)
    throw Error('Expected raw mirror-resident Wasm and two detail levels');
  const module=new WebAssembly.Module(wasm);
  const section=name=>WebAssembly.Module.customSections(module,'world.'+name)[0];
  const vertices=new Float32Array(section('vertices'));
  const Index=meta.indexFormat==='uint16'?Uint16Array:Uint32Array;
  const indices=new Index(section('indices'));
  // At depth 2, the primary origin is eye + 2*(dir + .002*normal).
  // Unfolding the reflection puts the virtual eye at z = -2 + .004.
  // The vertical half-angle has tangent .5, so focal length = height.
  const eyeZ=-2+2*.002;
  return meta.residency.map(({ids},i)=>{
    const mesh=meta.meshes[ids[0]],lod=mesh.lods[levels[i]];
    if(ids.length!==1||!lod)throw Error('Unexpected badge mesh or level');
    const [first,count]=lod,mask=new Uint8Array(width*height);
    const cx=i===0?-2.35:2.35;
    function point(j){
      const k=8*(mesh.base+indices[j]);
      // Each badge is turned 180 degrees about Y, then placed at z=4.
      const scale=height/(4-vertices[k+2]-eyeZ);
      return [width/2+(cx-vertices[k])*scale,height/2-vertices[k+1]*scale];
    }
    for(let j=first;j<first+count;j+=3){
      const a=point(j),b=point(j+1),d=point(j+2);
      const sign=Math.sign(edge(a,b,d[0],d[1]));
      if(!sign)continue;
      const left=Math.max(0,Math.floor(Math.min(a[0],b[0],d[0])));
      const top=Math.max(0,Math.floor(Math.min(a[1],b[1],d[1])));
      const right=Math.min(width,Math.ceil(Math.max(a[0],b[0],d[0])));
      const bottom=Math.min(height,Math.ceil(Math.max(a[1],b[1],d[1])));
      for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
        const u=x+.5,v=y+.5;
        if(sign*edge(a,b,u,v)>=0&&sign*edge(b,d,u,v)>=0&&sign*edge(d,a,u,v)>=0)
          mask[y*width+x]=1;
      }
    }
    return mask;
  });
}

function edge(a,b,x,y){
  return (b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]);
}
