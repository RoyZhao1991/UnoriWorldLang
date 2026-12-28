// Interval operations for offline binary64 model analysis. Keep the
// separate physical reference implementation independent of this backend.
const {min,max,abs,sqrt}=Math;
export const mid=([a,b])=>(a+b)*.5;
export const mag=([a,b])=>max(abs(a),abs(b));
export function pad(a,b=a){
  const e=8*Number.EPSILON*(1+max(abs(a),abs(b)));
  if(!Number.isFinite(a-e)||!Number.isFinite(b+e)||a>b)throw new RangeError('Unbounded interval');
  return [a-e,b+e];
}
export const add=([a,b],[c,d])=>pad(a+c,b+d);
export const sub=([a,b],[c,d])=>pad(a-d,b-c);
export const scale=(n,[a,b])=>n<0?pad(n*b,n*a):pad(n*a,n*b);
export function mul([a,b],[c,d]){
  const p=a*c,q=b*d,r=a*d,s=b*c;
  return pad(min(p,q,r,s),max(p,q,r,s));
}
export function div(x,[a,b]){
  if(a<=0&&b>=0)throw new RangeError('Interval division across zero');
  return mul(x,pad(1/b,1/a));
}
export function root([a,b]){
  if(a<=0)throw new RangeError('Square root needs a positive lower bound');
  return pad(sqrt(a),sqrt(b));
}
// Reduce to [-pi/4,pi/4] and use the Taylor polynomial through order 18.
// At |x|<128 the absolute guard covers reduction, rounding and truncation.
// Large arguments fall back to the full codomain, never an unchecked libm
// endpoint estimate. Interior extrema are covered by |f''| <= 1.
export function trig([a,b]){
  const x=(a+b)*.5,k=Math.round(x/(Math.PI/2)),r=x-k*(Math.PI/2);
  if(abs(x)>=128)return [[-1,1],[-1,1]];
  let s=0,c=1,p=1;
  for(let j=1;j<=18;j++){
    p*=r/j;
    if(j%2)s+=j%4===1?p:-p;
    else c+=j%4===0?p:-p;
  }
  const q=(k%4+4)%4,f=[s,c,-s,-c,s],h=(b-a)*.5;
  function bound(x,dx){
    const e=min(h,h*(abs(dx)+h*.5+5e-13))+5e-13;
    return [max(-1,x-e),min(1,x+e)];
  }
  return [bound(f[q],f[q+1]),bound(f[q+1],f[q])];
}
