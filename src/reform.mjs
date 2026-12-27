// Offline converter for two unrelated indexed meshes. Produces a standard
// wlrig-1 rest mesh and animated targets, with no additional runtime dependency.
import {createSpatial} from '../runtime/spatial.js';

const xyz=(p,i)=>[p[3*i],p[3*i+1],p[3*i+2]];
const sub=(a,b)=>a.map((x,k)=>x-b[k]);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const len2=v=>dot(v,v);
const unit=v=>{const s=1/Math.hypot(...v);return v.map(x=>x*s)};
const exact=v=>Number.isFinite(v)&&Number.isFinite(Math.fround(v));
function faces({pos,idx,positions=pos,indices=idx,uv}){
  if(!positions?.length||positions.length%3||!positions.every(exact)||!indices?.length||indices.length%3)
    throw Error('expected packed xyz and triangles');
  const n=positions.length/3;
  if(!indices.every(i=>Number.isInteger(i)&&i>=0&&i<n))throw Error('invalid vertex index');
  if(uv?.length&&(uv.length!==n*2||!uv.every(exact)))throw Error('invalid UV');
  const out=[];
  for(let i=0;i<indices.length;i+=3){
    const pts=[indices[i],indices[i+1],indices[i+2]].map(j=>
      [...xyz(positions,j),uv?.[2*j]??0,uv?.[2*j+1]??0]);
    const axis=cross(sub(pts[1],pts[0]),sub(pts[2],pts[0]));
    const mass=Math.hypot(...axis);
    if(mass>0)out.push({pts,mass,normal:unit(axis)});
  }
  if(!out.length)throw Error('empty surface');
  return out;
}
// Longest-edge bisection preserves winding and the exact boundary in both
// endpoint surfaces. Each heap update touches at most log2(face count) nodes.
function equalize(list,count){
  if(list.length===count)return;
  const down=i=>{
    while(2*i+1<list.length){
      let j=2*i+1;
      if(j+1<list.length&&list[j+1].mass>list[j].mass)j++;
      if(list[j].mass<=list[i].mass)break;
      [list[i],list[j]]=[list[j],list[i]];
      i=j;
    }
  };
  for(let i=(list.length>>1)-1;i>=0;i--)down(i);
  while(list.length<count){
    const {pts,normal,mass}=list[0];
    const lengths=pts.map((p,i)=>len2(sub(p,pts[(i+1)%3])));
    const corner=lengths.indexOf(Math.max(...lengths));
    const a=pts[corner],b=pts[(corner+1)%3],c=pts[(corner+2)%3];
    const mid=a.map((x,i)=>(x+b[i])*.5);
    list[0]={pts:[a,mid,c],normal,mass:mass/2};
    down(0);
    list.push({pts:[mid,b,c],normal,mass:mass/2});
    for(let i=list.length-1;i>0;){
      const j=(i-1)>>1;
      if(list[i].mass<=list[j].mass)break;
      [list[i],list[j]]=[list[j],list[i]];i=j;
    }
  }
}
function centroids(list){
  const centers=new Float64Array(3*list.length);
  list.forEach(({pts:[a,b,c]},i)=>{
    for(let k=0;k<3;k++)centers[3*i+k]=(a[k]+b[k]+c[k])/3;
  });
  return centers;
}
export function morphRig(source,target,{triangles,notices=[]}={}){
  const left=faces(source),right=faces(target);
  const minimum=Math.max(left.length,right.length);
  const count=triangles??minimum;
  if(!Number.isSafeInteger(count)||count<minimum||count>87381)
    throw RangeError('expected at least both input triangle counts, at most 87381 triangles');
  equalize(left,count);equalize(right,count);
  const ids=createSpatial().match(centroids(left),centroids(right)).target;
  const positions=[],uv=[],indices=[],weights=[],normals=[],move=[],turn=[];
  let pad=0;
  for(let i=0;i<count;i++){
    const a=left[i],b=right[ids[i]],dn=sub(b.normal,a.normal);
    // Only cyclic permutations preserve the target triangle's orientation.
    const costs=[0,1,2].map(k=>a.pts.reduce((t,p,j)=>t+len2(sub(p,b.pts[(k+j)%3])),0));
    const first=costs.indexOf(Math.min(...costs));
    const opposite=dot(a.normal,b.normal)<-.95;
    // An additional normal-only channel prevents cancellation at 180 degrees.
    const tangent=opposite?unit(sub(a.pts[1],a.pts[0]).slice(0,3)):null;
    for(let k=0;k<3;k++){
      const j=indices.length,p=a.pts[k],q=b.pts[(first+k)%3];
      const delta=sub(q,p).slice(0,3);
      if(!delta.every(exact))throw RangeError('morph displacement overflow');
      pad=Math.max(pad,Math.hypot(...delta));
      positions.push(p[0],p[1],p[2]);uv.push(p[3],p[4]);
      normals.push(...a.normal);indices.push(j);weights.push([[0,1]]);
      move.push([j,...delta,...dn]);
      if(opposite)turn.push([j,0,0,0,...tangent]);
    }
  }
  return {format:'wlrig-1',joints:[{name:'origin',parent:-1,pivot:[0,0,0]}],
    targets:[{name:'shape',deltas:move},{name:'turn',deltas:turn}],
    positions,uv,normals,indices,weights,pad:Math.max(1e-5,pad*1.001),
    notices:[...new Set([...(source.notices??[]),...(target.notices??[]),...notices])]};
}
