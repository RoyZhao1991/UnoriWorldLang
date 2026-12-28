import {fitMap,layout} from './equation-atlas.mjs';
import {inverseKernel} from './equation-inverse-wgsl.mjs';
export {packTargets} from './equation-atlas.mjs';

export function planMap(domain,{nx=16,ny=16,bins=32},size){
  const {degree,records}=layout;
  return plan;
  function plan(count,capacity=8,nativeWidth){
    if(!Number.isInteger(count)||count<1||count>64*65535||
       !Number.isInteger(capacity)||capacity<1||capacity>16)
      throw RangeError('Invalid target count or result capacity');
    const buffer=(name,count)=>({name,count,width:4,type:'vec4'});
    const code=inverseKernel({count,capacity,degree,records,bins,nx,ny,domain,nativeWidth});
    return {buffers:[buffer('atlas',size),buffer('targets',count),buffer('dst',count*(1+capacity))],
      jobs:[{name:'inverse',rate:'frame',target:'dst',reads:['atlas','targets'],groups:Math.ceil(count/64),code}]};
  }
}

export function patchMap(model,domain,config={}){
  const {atlas,owners,stats}=fitMap(model,domain,config);
  const plan=planMap(domain,config,atlas.length/4),id=stats.tiles;
  // Reassemble local coordinates in binary64. No iteration, filtering or
  // evaluation on the host. The determinant is the actual GPU result.
  function read(words,i,capacity=8){
    const start=i*(capacity+1)*4,n=words[start];
    if(!Number.isInteger(n)||n<0||n>capacity)throw RangeError('Invalid candidate count');
    const roots=[];
    for(let j=0;j<n;j++){
      const p=start+4*(j+1),tile=words[p],s=4*tile;
      if(!Number.isInteger(tile)||tile<0||tile>=id)throw RangeError('Invalid candidate owner');
      const u=owners[s]+owners[s+2]*words[p+1],v=owners[s+1]+owners[s+3]*words[p+2];
      roots.push({u,v,jacobian:words[p+3]});
    }
    return {roots,overflow:words[start+1],attempts:words[start+2],critical:words[start+3]};
  }
  return {atlas,plan,read,stats};
}
