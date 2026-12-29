export const f=Math.fround,dt=f(1/60),S=f(1/dt),tau=f(Math.sqrt(2**-23));
export function oldStep(x){
 const s0=f(S+1),g1=f(S+f(S/s0)),s1=f(g1+1),s2=f(S+f(g1/s1));
 const t0=f(S*x[0]),t1=f(f(S*x[1])+f(f(1/s0)*t0)),t2=f(f(S*x[2])+f(f(1/s1)*t1));
 const z=f(t2/s2),y=f(f(t1/s1)+f(f(1/s1)*z)),xx=f(f(t0/s0)+f(f(1/s0)*y));
 return [xx,y,z];
}
export function byMode(x,s=S){
 const [a,b,c]=x;
 const m=(a+b+c)/3,odd=(a-c)/2*s/(s+1),even=(a-2*b+c)/6*s/(s+3);
 return [m+odd+even,m-2*even,m-odd+even];
}
function total(terms){
 let s=0,c=0;
 for(const v of terms){
   const t=f(s+v),p=f(t-s);
   c=f(c+f(f(s-f(t-p))+f(v-p)));
   s=t;
 }
 return f(s+c);
}
export function check(x,y){
 const rows=y.map((v,i)=>{
   const d=f(S*f(v-x[i]));
   const left=i?f(v-y[i-1]):0,right=i<2?f(v-y[i+1]):0;
   const e=total([d,left,right]),b=f(tau*total([Math.abs(d),Math.abs(left),Math.abs(right)]));
   return {d,left,right,e,b,ratio:Math.abs(e)/b};
 });
 return {y,rows,max:Math.max(...rows.map(r=>Math.abs(r.e))),ok:rows.every(r=>Math.abs(r.e)<=r.b)};
}

// All three previous highs are 2. At any accepted point the normalized
// highs must stay equal to 2 and the low words remain in the previous
// range (see bound in the report). The candidates occupy one f32 bin.
export function lattice(x){
 const q=2**-49; // f32 spacing on [2^-26,2^-25)
 if(x.some(v=>v>-(2**-26)||v<=-(2**-25)))throw Error('outside claimed bin');
 const ref=byMode(x),near=ref.map(f);
 const Q=Math.max(...x)-Math.min(...x),alpha=0.0004;
 const radius=4*alpha*Q/((1-alpha)*S*q);
 const n=Math.ceil(radius+.5);
 let scanned=0,feasible=0,minRatio=Infinity,minPoint;
 for(let i=-n;i<=n;i++)for(let j=-n;j<=n;j++)for(let k=-n;k<=n;k++){
   const y=[near[0]+i*q,near[1]+j*q,near[2]+k*q];
   const v=check(x,y);
   scanned++;if(v.ok)feasible++;
   const ratio=Math.max(...v.rows.map(row=>row.ratio));
   if(ratio<minRatio){minRatio=ratio;minPoint=y;}
 }
 return {q,alpha,radius,n,scanned,feasible,minRatio,minPoint,ref,near,nearCheck:check(x,near)};
}
