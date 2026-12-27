// World blocks write 16 words per placement. Preserve their exact bits
// while expanding mesh regions and applying the final BVH permutation.
// Read positions as floats and batch identifiers as integers, in place.
const stride=16;
function copy(dst,to,src,from,width){
  for(let j=0;j<width;j++)dst[to+j]=src[from+j];
}

export function expandRegions(words,colors,siblings){
  const count=words.length/stride;
  let total=count;
  if(siblings.size){
    for(let j=3;j<words.length;j+=stride)total+=siblings.get(words[j])?.length??0;
  }
  if(total===count)return {words,colors};
  const expanded=new Int32Array(total*stride),rays=colors&&new Int32Array(total*4);
  expanded.set(words);
  if(rays)rays.set(colors);
  let next=count;
  for(let j=0;j<count;j++){
    const list=siblings.get(words[stride*j+3]);
    if(!list)continue;
    for(const batch of list){
      copy(expanded,stride*next,words,stride*j,stride);
      expanded[stride*next+3]=batch;
      if(rays)copy(rays,next*4,colors,j*4,4);
      next++;
    }
  }
  return {words:expanded,colors:rays};
}

// Compute q v q^-1 in the original evaluation order. No f32 rounding
// until the serialized bounds, including for rotated nonuniform scales.
function rotate(q,x,y,z){
  const a=2*(q[1]*z-q[2]*y),b=2*(q[2]*x-q[0]*z),c=2*(q[0]*y-q[1]*x);
  return [x+q[3]*a+(q[1]*c-q[2]*b),y+q[3]*b+(q[2]*a-q[0]*c),z+q[3]*c+(q[0]*b-q[1]*a)];
}
function shape(f,o,plan,sphere,id){
  const q=f.subarray(o+4,o+8),h=plan.half,x=f[o+8],y=f[o+9],z=f[o+10];
  const center=rotate(q,sphere[id*4]*x,sphere[id*4+1]*y,sphere[id*4+2]*z);
  const scale=Math.max(Math.abs(x),Math.abs(y),Math.abs(z));
  const radius=sphere[id*4+3]*scale;
  const a=rotate(q,h[0]*x,0,0),b=rotate(q,0,h[1]*y,0),c=rotate(q,0,0,h[2]*z);
  const half=[0,1,2].map(k=>Math.abs(a[k])+Math.abs(b[k])+Math.abs(c[k]));
  const extent=half.map(v=>Math.min(v,radius)+1e-5*(1+radius));
  return {center,scale,radius,half,extent};
}
function sameTransform(words,o){
  for(let j=o+4;j<o+11;j++)if(words[j]!==words[j-stride])return false;
  return true;
}

export function placementBounds(words,plans,sphere,batches,materials,bounded){
  const f=new Float32Array(words.buffer,words.byteOffset,words.length);
  const spheres=new Array(words.length/stride),extents=new Array(spheres.length);
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  let previous=-1,geometry,fixedCasters=true;
  for(let j=0;j<spheres.length;j++){
    const o=j*stride,{mesh,mat}=batches[words[o+3]],m=materials[mat];
    if(!m.medium&&!m.blend&&m.displace)fixedCasters=false;
    // Translation, tint and finish may vary independently. Reuse only
    // geometry, keyed by the mesh and all seven rotation/scale words.
    if(previous!==mesh||!sameTransform(words,o)){
      geometry=shape(f,o,plans[mesh],sphere,mesh);
      previous=mesh;
    }
    const {center,scale,radius,half,extent}=geometry;
    const bound=[f[o]+center[0],f[o+1]+center[1],f[o+2]+center[2],radius];
    spheres[j]=bound;
    extents[j]=extent;
    if(bounded&&m.medium&&m.displace){
      const pad=plans[mesh].r.pad*scale;
      for(let k=0;k<3;k++){
        const reach=half[k]+pad+1e-5*(1+radius+Math.abs(bound[k]));
        lo[k]=Math.min(lo[k],bound[k]-reach);
        hi[k]=Math.max(hi[k],bound[k]+reach);
      }
    }
  }
  const region=lo.every(Number.isFinite)&&hi.every(Number.isFinite)?[...lo,...hi]:undefined;
  return {spheres,extents,fixedCasters,region};
}

export function orderPlacements({words,colors},order,spheres,extents){
  const n=order.length;
  const inst=new Int32Array(n*stride),rays=colors&&new Int32Array(n*4);
  const bounds=new Float32Array(n*4),half=new Float32Array(n*3);
  for(let j=0;j<n;j++){
    const i=order[j];
    copy(inst,j*stride,words,i*stride,stride);
    if(rays)copy(rays,j*4,colors,i*4,4);
    bounds.set(spheres[i],j*4);
    half.set(extents[i],j*3);
  }
  return {inst,rays,bounds,half};
}
