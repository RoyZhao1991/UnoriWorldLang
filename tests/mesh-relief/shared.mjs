// Both independent renderers call this function in the browser to expand
// the topology. The WL path bakes its own mesh and creates its own tables.
export function grid(){
  const coords=[],indices=[];
  for(let i=0;i<=64;i++)for(let j=0;j<=16;j++)coords.push(i/64,j/16,0);
  for(let i=0;i<64;i++){
    for(let j=0;j<16;j++){const k=i*17+j;indices.push(k,k+17,k+18,k,k+18,k+1);}
  }
  const order=new Map(),points=[];
  const local=indices.map(index=>{
    if(!order.has(index)){order.set(index,order.size);points.push(...coords.slice(3*index,3*index+3));}
    return order.get(index);
  });
  return {points:new Float32Array(points),indices:new Uint16Array(local),count:72};
}
