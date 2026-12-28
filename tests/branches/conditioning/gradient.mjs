import {forward} from './paths.mjs';
import {frame} from './inputs.mjs';
import {cases,sum} from './cases.mjs';
import assert from 'node:assert/strict';
const {abs,hypot,log,exp}=Math;
// Smooth numerator of a path's HDR channel sum. Derivative of the signed
// determinant is taken separately so the finite differences do not sample
// a 1/abs(J) singularity on the opposite side of a fold.
function B(f,[x,y]){
 const [a,b,c]=f.outgoing,eye=hypot(x,y,13.996);
 const edge=.8*(1+(x*a+y*b+13.996*c)/eye)-.5;
 const diffuse=(1+edge*(1-13.996/eye)**5)*(1+edge*(1-c)**5);
 return 1.65*.8*.82*f.pass*diffuse*sum([.62,.23,.035].map(k=>exp(-k*f.distance)));
}
const inc=([x,y],j,h)=>j?[x,y+h]:[x+h,y];
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const D=(g,d)=>g[0]*d[0]+g[1]*d[1];
export function gradient(q,roots,h=1e-6){
 const {phase}=frame(q),{screen:p}=cases(q).ref,F=u=>forward(...u,phase);
 let E=0,grad=[0,0],minDet=Infinity;
 for(const r of roots){
  let u=r.exit;
  for(let it=0;it<3;it++){
   const {receiver,dx,dy,jacobian:J}=F(u),[a,b]=sub(p,receiver);
   u=[u[0]+(a*dy[1]-b*dy[0])/J,u[1]+(b*dx[0]-a*dx[1])/J];
  }
  const f=F(u),{dx,dy,jacobian:J}=f,L=B(f,p)/abs(J);
  assert.ok(hypot(...sub(p,f.receiver))<5e-14);
  minDet=Math.min(minDet,abs(J));
  const [a,b]=[0,1].map(j=>{
   const hi=F(inc(u,j,h)),lo=F(inc(u,j,-h));
   return (log(B(hi,p))-log(B(lo,p))-(hi.jacobian-lo.jacobian)/J)/(2*h);
  });
  // D(F^-1)^T applied to partial_u log(E_i), then direct screen derivative.
  const v=[(dy[1]*a-dx[1]*b)/J,(dx[0]*b-dy[0]*a)/J];
  for(let i=0;i<2;i++){
   const direct=(log(B(f,inc(p,i,h)))-log(B(f,inc(p,i,-h))))/(2*h);
   grad[i]+=L*(v[i]+direct);
  }
  E+=L;
 }
 assert.ok(abs(E/sum(q.rgb)-1)<1e-6);
 const g=grad.map(v=>v/E),world=.01/hypot(...g),pixel=world/(2*13.996*Math.tan(.05)/(q.w*9/16));
 const halfUlp=p.map(v=>2**(Math.floor(Math.log2(Math.abs(v)))-24));
 const worst=D(g.map(abs),halfUlp);
 return {g,world,pixel,minDet,worst,expected:E};
}
export function predict(q,g,target){return D(g,sub(target,cases(q).ref.screen));}
