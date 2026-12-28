// Interval operations for offline binary64 model analysis. Keep the
// separate physical reference implementation independent of this backend.
const {min,max,abs,sqrt}=Math;
export const mid=([a,b])=>(a+b)*.5;
export const mag=([a,b])=>max(abs(a),abs(b));
// The graph evaluator supplies private output slots. Callers which keep a
// box (the isolator, the interpreter) omit the slot and own the result.
export function pad(a,b=a,out=[0,0]){
  const e=8*Number.EPSILON*(1+max(abs(a),abs(b)));
  if(!Number.isFinite(a-e)||!Number.isFinite(b+e)||a>b)throw new RangeError('Unbounded interval');
  out[0]=a-e;out[1]=b+e;
  return out;
}
export const add=(x,y,out)=>pad(x[0]+y[0],x[1]+y[1],out);
export const sub=(x,y,out)=>pad(x[0]-y[1],x[1]-y[0],out);
export const scale=(n,[a,b])=>n<0?pad(n*b,n*a):pad(n*a,n*b);
export function mul(x,y,out){
  const p=x[0]*y[0],q=x[1]*y[1],r=x[0]*y[1],s=x[1]*y[0];
  return pad(min(p,q,r,s),max(p,q,r,s),out);
}
export function div(x,y,out=[0,0]){
  if(y[0]<=0&&y[1]>=0)throw new RangeError('Interval division across zero');
  return mul(x,pad(1/y[1],1/y[0],out),out);
}
export function root(x,out){
  if(x[0]<=0)throw new RangeError('Square root needs a positive lower bound');
  return pad(sqrt(x[0]),sqrt(x[1]),out);
}
export function neg(x,out=[0,0]){
  out[0]=-x[1];out[1]=-x[0];return out;
}
// Reduce to [-pi/4,pi/4] and use the Taylor polynomial through order 18.
// At |x|<128 the absolute guard covers reduction, rounding and truncation.
// Large arguments fall back to the full codomain, never an unchecked libm
// endpoint estimate. Interior extrema are covered by |f''| <= 1.
export function trig([a,b],pair=[[0,0],[0,0]]){
  const x=(a+b)*.5,k=Math.round(x/(Math.PI/2)),r=x-k*(Math.PI/2);
  if(abs(x)>=128){
    pair[0][0]=pair[1][0]=-1;pair[0][1]=pair[1][1]=1;return pair;
  }
  let s=0,c=1,p=1;
  for(let j=1;j<=18;j++){
    p*=r/j;
    if(j%2)s+=j%4===1?p:-p;
    else c+=j%4===0?p:-p;
  }
  const q=(k%4+4)%4,f=[s,c,-s,-c,s],h=(b-a)*.5;
  function bound(x,dx,dst){
    const e=min(h,h*(abs(dx)+h*.5+5e-13))+5e-13;
    dst[0]=max(-1,x-e);dst[1]=min(1,x+e);
  }
  bound(f[q],f[q+1],pair[0]);bound(f[q+1],f[q],pair[1]);return pair;
}
