import {mid} from '../../projection/cert/optics.mjs';
import {disk} from '../../projection/cert/disks.mjs';
const {abs,max}=Math;
// Compute numerical values from the centres of isolated branch boxes,
// independently certifying their positions after all solves are finished.
// Audit-only disk checks and numerical evaluation counts remain separate.
export function refine(model,p,r){
 let checks=0;
 let u=mid(r.box.slice(0,2)),v=mid(r.box.slice(2));
 for(let k=1;k<=10;k++){
   const [x,y,a,b,c,d,path]=model.eval(u,v);
   const X=x-p[0],Y=y-p[1],det=a*d-b*c;
   if(!det)return {evals:k,checks,ok:false};
   const dx=(d*X-b*Y)/det,dy=(a*Y-c*X)/det;
   if(max(abs(X),abs(Y),abs(dx),abs(dy))<=1e-8){
     checks++;
     const B=disk(model,p[0],p[1],{u,v,jacobian:det});
     if(B&&det*r.orientation>0&&B.every((x,i)=>i%2?x<=r.H[i]:x>=r.H[i]))return {evals:k,checks,path,ok:true,err:max(abs(X),abs(Y)),correction:max(abs(dx),abs(dy))};
     return {evals:k,checks,ok:false};
   }
   u-=dx;v-=dy;
 }
 return {evals:10,checks,ok:false};
}
