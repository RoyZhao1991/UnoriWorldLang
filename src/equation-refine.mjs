import {mul,sub,mag} from './equation-bounds.mjs';

const {min,max,abs}=Math;
const hull=(a,b)=>[min(a[0],b[0]),max(a[1],b[1]),min(a[2],b[2]),max(a[3],b[3])];
const overlaps=(a,b)=>a[0]<=b[1]&&a[1]>=b[0]&&a[2]<=b[3]&&a[3]>=b[2];

export function refineWindows(model,domain,target,config,{maxBoxes=4096,maxDepth=48,maxWindows=8,tolerance=1e-6}={}){
  const result={status:'pending',boxes:0,depth:0,leaves:0,windows:[]},limit=Symbol(),leaves=[];
  // Heuristic only. Estimate one f32 ulp across a chart of the
  // residual image. Do not over-refine into binary64 cancellation.
  // The final test still checks the original, unmodified equation.
  const span=tolerance*2**23*min(config.nx,config.ny);
  // Reject only via inclusion of the original map. Derivative magnitudes
  // determine subdivision quality; they never infer that a root exists.
  function walk(T,d){
    if(result.boxes>=maxBoxes)throw limit;
    result.boxes++;
    const {X,Y,J:[a,b,c,e]}=model.image(T);
    if(target[0]<X[0]||target[0]>X[1]||target[1]<Y[0]||target[1]>Y[1])return;
    result.depth=max(result.depth,d);
    const det=sub(mul(a,e),mul(b,c));
    if(det[0]>0||det[1]<0){
      const [l,r]=det;
      // Subdivide if the absolute determinant spans more than five binary orders.
      if(32*min(abs(l),abs(r))>=mag(det)&&max(X[1]-X[0],Y[1]-Y[0])<=span){leaves.push(T);return;}
    }
    if(d>=maxDepth)throw limit;
    const [x,X1,y,Y1]=T,u=(x+X1)*.5,v=(y+Y1)*.5;
    if(!(u>x&&u<X1&&v>y&&v<Y1))throw limit;
    walk([x,u,y,v],d+1);walk([u,X1,y,v],d+1);
    walk([x,u,v,Y1],d+1);walk([u,X1,v,Y1],d+1);
  }
  try{
    // The base grid is the original full-domain grid.
    const [x,X,y,Y]=domain,{nx,ny}=config;
    const u=i=>i===nx?X:x+(X-x)*i/nx;
    const v=i=>i===ny?Y:y+(Y-y)*i/ny;
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++)walk([u(i),u(i+1),v(j),v(j+1)],0);
  }catch(e){
    if(e!==limit)throw e;
    return {...result,status:'budget'};
  }
  result.leaves=leaves.length;
  // Expand each retained owner to leave room for roots on cell boundaries.
  // Join touching windows and close transitive intersections. All windows
  // lie within the supplied domain and are disjoint before dispatch.
  const groups=[];
  for(const [x,X,y,Y] of leaves){
    const u=X-x,v=Y-y;
    let b=[max(domain[0],x-u),min(domain[1],X+u),max(domain[2],y-v),min(domain[3],Y+v)];
    for(let i=0;i<groups.length;){
      if(!overlaps(b,groups[i])){i++;continue;}
      b=hull(b,groups[i]);groups.splice(i,1);i=0;
    }
    groups.push(b);
    if(groups.length>maxWindows*8)return {...result,status:'budget'};
  }
  if(groups.length>maxWindows)return {...result,status:'budget'};
  result.windows=groups;result.status='bounded';
  return result;
}
