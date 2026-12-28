import {packIndex} from './equation-index.mjs';
// Shared forward charts for batched inversion of a smooth two-dimensional
// @equation. Only F, the domain and the resolution enter this construction.
// The polynomial is a proposal model. Only isolation of the ORIGINAL
// equation can establish completeness or accept an unresolved critical box.
import {streamTiles} from './equation-isolation.mjs';
const {min,max,abs,fround}=Math;
const degree=6,width=degree+1,records=5+(width*width-1)/2;
const nodes=Array.from({length:width},(_,i)=>i===degree/2?0:Math.cos(i*Math.PI/degree));
// Lagrange basis at Chebyshev-Lobatto nodes, columns in increasing powers.
function polynomial(i){
  let p=[1];
  for(let j=0;j<width;j++)if(i!==j){
    const s=1/(nodes[i]-nodes[j]);
    p=Array.from({length:p.length+1},(_,k)=>((p[k-1]??0)-nodes[j]*(p[k]??0))*s);
  }
  return p;
}
const basis=nodes.map((_,i)=>polynomial(i));
function transform(src,dst){
  dst.fill(0);
  for(let j=0;j<width;j++)for(let i=0;i<width;i++){
    const s=2*(j*width+i),a=src[s],b=src[s+1],weights=basis[i];
    for(let k=0;k<width;k++){
      const d=2*(k*width+j),w=weights[k];
      dst[d]+=a*w;dst[d+1]+=b*w;
    }
  }
}
function check(v){
  if(!Number.isFinite(fround(v)))throw new RangeError('Map exceeds finite f32 range');
}
function split(dst,k,a,b){
  check(a);check(b);
  dst[k]=a;dst[k+1]=b;
  dst[k+2]=a-dst[k];dst[k+3]=b-dst[k+1];
}
export function packTargets(xy){
  if(!xy.length||xy.length%2)throw RangeError('Expected pairs of target coordinates');
  const t=new Float32Array(xy.length*2);
  for(let i=0;i<xy.length;i+=2)split(t,2*i,xy[i],xy[i+1]);
  return t;
}
export function fitMap(model,domain,{nx=16,ny=16,bins=32,budget=Infinity}={},retain=true){
  if(nx*ny>65536)throw RangeError('Too many local charts');
  // Reject an oversized plan before fitting or allocating its charts.
  const fixed=16*(1+bins*bins+nx*ny*records);
  const checkSize=links=>{
    if(fixed+16*Math.ceil(links/4)>budget)throw RangeError('inverse tables exceed the GPU storage budget');
  };
  checkSize(nx*ny);
  const sample=model.sampler();
  const coeff=new Float64Array(2*width*width),temp=coeff.slice();
  const block=new Float32Array(nx*ny*records*4);
  const owners=retain?new Float64Array(nx*ny*4):null;
  let lo=Infinity,low=Infinity,hi=-Infinity,high=-Infinity,id=0;
  const grid=streamTiles({...model,domain},{nx,ny,bins,overlap:1/1024},fitTile);
  function fitTile([a,b,c,d],view,sign,C,inner,center){
    const x=(a+b)*.5,y=(c+d)*.5,h=(b-a)*.5,k=(d-c)*.5;
    if(!(fround(h)>0&&fround(k)>0))throw RangeError('Degenerate chart');
    owners?.set([x,y,h,k],id*4);
    const base=id++*records*4;
    for(let j=0;j<width;j++)for(let i=0;i<width;i++)
      sample(x+h*nodes[i],y+k*nodes[j],coeff,2*(j*width+i));
    // Offsets stay small even when a tile is far from the global origin.
    const u=coeff[width*width-1],v=coeff[width*width];
    split(block,base+4,u,v);
    for(let i=0;i<coeff.length;i+=2){coeff[i]-=u;coeff[i+1]-=v;}
    transform(coeff,temp);transform(temp,coeff);
    let curvature=0;
    for(let i=2;i<coeff.length;i+=2){
      const n=(i>>1)%width+Math.floor((i>>1)/width);
      const a=coeff[i],b=coeff[i+1];
      curvature+=n*(n-1)*max(abs(a),abs(b));
      block[base+18+i]=a;block[base+19+i]=b;
    }
    block.set([h,k,sign,curvature],base+8);
    // Project the necessary condition K(T) intersects T into the
    // local unit square. Only the target residual varies per invocation.
    // Center interval width explicitly covers the two-word anchor.
    const flags=[+(b===domain[1]),+(d===domain[3])];
    block.set([0,0,...flags],base+16);
    if(C){
      const error=([l,r],x)=>max(abs(l-x),abs(r-x));
      const eu=error(center.X,u),ev=error(center.Y,v);
      const M=[C[0]/h,C[1]/h,C[2]/k,C[3]/k];
      const radius=(i,s)=>1+max(abs(inner[i]),abs(inner[i+1]))/s+
        abs(M[i])*eu+abs(M[i+1])*ev;
      const r=[radius(0,h),radius(2,k)];
      if([...M,...r].every(v=>Number.isFinite(fround(v)))){
        block.set(M,base+12);block.set(r,base+16);
      }
    }
    // Round image extents outwards before building the lookup buckets.
    for(let i=0;i<4;i++)block[base+i]=view[i]+(i%2?1:-1)*8*2**-23*(1+abs(view[i]));
    lo=min(lo,block[base]);hi=max(hi,block[base+1]);
    low=min(low,block[base+2]);high=max(high,block[base+3]);
  }
  if(!block.every(Number.isFinite))throw RangeError('Non-finite polynomial');
  const header=Float32Array.of(lo,low,bins/(hi-lo),bins/(high-low));
  if(!header.every(Number.isFinite)||!header[2]||!header[3])throw RangeError('Invalid output extent');
  const {atlas,links}=packIndex(block,id,records,bins,header,checkSize);
  return {atlas,owners,stats:{tiles:id,regular:grid.stats.regular,links,bytes:atlas.byteLength,degree,records}};
}

export function mapCapacity(nx,ny,bins){
  const maxLinks=Math.min(4194304,nx*ny*bins*bins);
  return 1+bins*bins+Math.ceil(maxLinks/4)+nx*ny*records;
}
export const layout={degree,records};
