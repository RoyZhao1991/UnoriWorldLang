import {frame,receiver} from './inputs.mjs';
import {target} from './paths.mjs';
const F=Math.fround;
export const sum=a=>a.reduce((x,y)=>x+y);
export const key=q=>[q.w,q.t,q.x,q.y].join('/');
const unit=v=>v.map(x=>x/Math.hypot(...v));
const sunAt=t=>{const angle=.033*Math.sin(.52*t);return [.6*Math.cos(angle),.6*Math.sin(angle),-.8]};
export function cases(q){
 const {x,y,w,t}=q,h=9*w/16,{phase,cam,sun}=frame(q),time=1.4*phase,screen=target(x,y,w).slice(0,2);
 const actual=unit(sun),dir=sunAt(phase),ref={screen,time,sun:dir};
 const angled=cam.map((v,i)=>v*[2*x+1-w,h-2*y-1][i]/[w,h][i]*13.996);
 const f32=receiver(q),fma=receiver(q,true);
 const chart=(hit,s=actual)=>hit.slice(0,2).map((v,i)=>v+F(F(8-hit[2])*F(sun[i]/sun[2]))+4*s[i]/s[2]);
 const param={O:F,C:F,time:F(phase*F(1.4)),sun:actual};
 return {ref,point32:{...ref,screen:screen.map(F)},cam:{...ref,screen:angled},direction:{...ref,screen:f32.dir.slice(0,2).map(v=>v*13.996)},
 hit:{...ref,screen:f32.hit},fma:{...ref,screen:fma.hit},plane:{...ref,screen:f32.hit.slice(0,2).map((v,i)=>v+(12-f32.hit[2])*dir[i]/dir[2])},
 origin:{...ref,O:F},coeff:{...ref,C:F},phase:{...ref,time:param.time},sun:{...ref,sun:actual},sunXY:{...ref,sun},tick:{...ref,time:1.4*t/60,sun:sunAt(t/60)},
 chart:{...ref,screen:chart(f32.hit),sun:actual},combined:{...param,screen:chart(f32.hit)},combinedFMA:{...param,screen:chart(fma.hit)},material:{...ref,...param}};
}
