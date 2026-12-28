import {add,sub,scale,mul,pad,cobalt} from '../../projection/cert/optics.mjs';
import {forward,target} from '../../triptych-reference.mjs';
import {seconds} from '../../branches/fold-lines.mjs';
import {readFileSync} from 'node:fs';
const {min,max,sqrt,hypot}=Math;
const one=pad(1);
function square(u){
 const [a,b]=u;return pad(a*b<=0?0:min(a*a,b*b),max(a*a,b*b));
}
// A sheared cubic, h=u^3-u, (X,Y)=(h+v/4-u/20,v-u/5).
export function cubic(){
 return {domain:[-2,2,-1.4,1.4],
  image([a,b,c,d]){
    const u=pad(a,b),v=pad(c,d),y=sub(v,scale(.2,u)),m=square(u);
    return {X:add(sub(mul(m,u),u),scale(.25,y)),Y:y,
      J:[sub(scale(3,m),pad(1.05)),pad(.25),pad(-.2),one]};
  },
  eval(u,v){const y=v-.2*u;return [u*u*u-u+.25*y,y,3*u*u-1.05,.25,-.2,1];}
 };
}
// Two coupled square maps. Every fully interior regular fibre has zero
// signed degree, with either zero or four roots. The predicate cannot
// distinguish them by orientation balance alone.
export function four(){
 return {domain:[-1.3,1.3,-1.3,1.3],
  image([a,b,c,d]){
    const u=pad(a,b),v=pad(c,d),r=square(u),s=square(v);
    return {X:add(r,scale(.25,s)),Y:sub(s,scale(.25,r)),J:[scale(2,u),scale(.5,v),scale(-.5,u),scale(2,v)]};
  },
  eval(u,v){return [u*u+.25*v*v,v*v-.25*u*u,2*u,.5*v,-.5*u,2*v];}
 };
}
export function optical(t){
 const s=seconds(t);
 return {...cobalt(s),eval(u,v){
   const path=forward(u,v,s),{receiver:[x,y],dx:[a,c],dy:[b,d]}=path;
   return [x,y,a,b,c,d,path];
 }};
}
export function populate(kind){
 const all=[];
 if(kind==='cubic'){
  const m=2/(3*sqrt(3));
  for(let i=-45;i<=45;i++)for(let j=-6;j<=6;j++){
    const t=i*.013,y=j*.1;
    all.push({p:[t+.25*y,y],expected:Math.abs(t)<m?3:1});
  }
 }else if(kind==='four'){
  for(let i=-4;i<=30;i++)for(let j=-4;j<=30;j++){
    const a=(i+.1)/32,b=(j+.2)/32;
    all.push({p:[a+.25*b,b-.25*a],expected:a>0&&b>0?4:0});
  }
 }else{
  const read=name=>JSON.parse(readFileSync(new URL('../../../evidence/'+name+'.json',import.meta.url)));
  const pts=[...read('projection/certificate').points,...read('continuation/forward').rows];
  for(const {x,y,w,t,expected,rgb} of pts){
    all.push({p:target(x,y,w).slice(0,2),expected,t,rgb,id:[w,t,x,y]});
  }
 }
 return all;
}
// Bench proposal source only. No expected count or certified positions.
export function propose(m,g,p,steps=4){
 const proposals=[];
 let evals=0;
 for(let [u,v] of g.guesses(p)){
   for(let k=0;k<steps;k++){
     const [x,y,a,b,c,d]=m.eval(u,v),det=a*d-b*c;evals++;
     if(hypot(x-p[0],y-p[1])<1e-13||Math.abs(det)<1e-15)break;
     const X=x-p[0],Y=y-p[1];u-=(d*X-b*Y)/det;v-=(a*Y-c*X)/det;
     if(!Number.isFinite(u+v))break;
   }
   if(Number.isFinite(u+v))proposals.push([u,v]);
 }
 return {proposals,evals};
}
