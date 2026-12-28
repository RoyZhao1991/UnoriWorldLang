// Reuse the uncertain determinant cells of the independent root count.
// Parameter space critical contours -> receiver scan line charts.
import {atlas} from '../projection/cert/atlas.mjs';
import {cobalt} from '../projection/cert/optics.mjs';
import {forward,target} from '../triptych-reference.mjs';
import {certify} from '../projection/cert/disks.mjs';
import {pathToFileURL} from 'node:url';
const {min,max,abs,floor,ceil,sqrt,hypot,cos,acos}=Math;
export const W=1920,H=1080,pitch=2*13.996*Math.tan(.05)/H,first=31,last=231;
export const ticks=[0,20,37,63,87,111,135,29,30,60];
export function seconds(t){
  let s=0;for(let j=0;j<t;j++)s=Math.fround(s+Math.fround(1/60));return s;
}
export function collect(t){
  const s=seconds(t),model=cobalt(s),cells=[];
  let building=true;
  function image(box){
    const m=model.image(box),[u,U,v,V]=box;
    if(building&&U>u&&V>v&&U-u<.004&&V-v<.004)cells.push(box);
    return m;
  }
  const a=atlas({...model,image});
  building=false;
  const {mask}=a.raster(W,H,first,last,pitch,true),pixels=[];
  for(let i=0;i<mask.length;i++)if(mask[i]===3){
    const x=i%W,y=first+floor(i/W);
    pixels.push({t,x,y,p:target(x,y,W).slice(0,2)});
  }
  return {t,s,model,pixels,cells};
}
const lerp=(a,b,x)=>a+(b-a)*x;
const at=(a,b,k)=>[lerp(a[0],b[0],k),lerp(a[1],b[1],k)];
const deriv=(p,r,j)=>(j?p.dy:p.dx)[r];
function solve2(f,p,x,y){
  const a=x-p.receiver[0],b=y-p.receiver[1],J=p.jacobian;
  return f(p.exit[0]+(p.dy[1]*a-p.dy[0]*b)/J,p.exit[1]+(p.dx[0]*b-p.dx[1]*a)/J);
}
export function build({s,cells,pixels},options={}){
 const {refine=0,margin=0,jTol=1e-5,fTol=1e-8}=options;
 const tags=[new Map(),new Map()],cache=new Map(),edges=new Map();
 const stats={corners:0,edgeSamples:0,segments:0,items:0,charts:0,foldSamples:0};
 const field=(u,v)=>forward(u,v,s);

 function get(u,v){
   const k=u+','+v;
   let p=cache.get(k);
   if(!p){
     p=field(u,v);p.id=stats.corners++;
     cache.set(k,p);
   }
   return p;
 }
 function next(a,b){
   if(a.jacobian*b.jacobian>=0)return;
   const key=min(a.id,b.id)*1e6+max(a.id,b.id);
   if(edges.has(key))return edges.get(key);
   let p;
   for(let i=0;i<=refine;i++){
     p=field(...at(a.exit,b.exit,-a.jacobian/(b.jacobian-a.jacobian)));
     stats.edgeSamples++;
     if(a.jacobian*p.jacobian<0)b=p;else a=p;
   }
   edges.set(key,p);
   return p;
 }
 for(const {x,y,p} of pixels)for(let j=0;j<2;j++)tags[j].set(j?y:x,{value:p[j],segments:[],events:[]});
 function emit(a,b){
   stats.segments++;
   for(let j=0;j<2;j++){
     const A=a.receiver[j],B=b.receiver[j],z=x=>j?H/2-.5-x/pitch:W/2-.5+x/pitch;
     const low=ceil(min(z(A),z(B))-margin),high=floor(max(z(A),z(B))+margin);
     for(let i=low;i<=high;i++){
       const row=tags[j].get(i);
       if(!row)continue;
       const d=(row.value-A)/(B-A);
       if(!(d>=-.5&&d<=1.5))continue;
       row.segments.push({a,b,d,weak:lerp(a.receiver[1-j],b.receiver[1-j],d)});
       stats.items++;
     }
   }
 }
 for(const [u,U,v,V] of cells){
   const a=get(u,v),b=get(U,v),c=get(U,V),d=get(u,V);
   const roots=[next(a,b),next(b,c),next(c,d),next(d,a)].filter(Boolean);
   if(roots.length===2)emit(...roots);
   if(roots.length===4){emit(roots[0],roots[1]);emit(roots[2],roots[3]);}
 }
 function refineEvent(e,j,strong){
   if(e.done)return e.solution;
   e.done=true;
   const {a,b,d}=e;
   let [u,v]=at(a.exit,b.exit,d);
   let p=field(u,v);stats.foldSamples++;
   const axis=abs(p.dy[j])>abs(p.dx[j])?1:0;
   const l=deriv(p,j,axis);
   if(abs(l)<.1)return;
   const h=.00005;
   // Unknowns are (F_j - strong, det DF). The first row is exact.
   // One secant measurement estimates the second row transverse to the
   // contour, using the contour tangent constrained by adjacent vertices.
   const du=b.exit[0]-a.exit[0],dv=b.exit[1]-a.exit[1];
   const len=hypot(du,dv);
   if(len<1e-14)return;
   const n0=dv/len,n1=-du/len;
   const test=field(u+h*n0,v+h*n1);stats.foldSamples++;
   let g=(test.jacobian-p.jacobian)/h;
   let gx=n0*g,gy=n1*g;
   for(let k=0;k<7;k++){
     const f=p.receiver[j]-strong,F=p.jacobian;
     if(abs(F)<jTol&&abs(f)<fTol){
       const result={p,weak:p.receiver[1-j],gx,gy};
       e.solution=result;stats.charts++;return result;
     }
     const A=p.dx[j],B=p.dy[j],J=A*gy-B*gx;
     if(abs(J)<1e-10)return;
     const x=(B*F-gy*f)/J,y=(gx*f-A*F)/J;
     if(hypot(x,y)>.02)return;
     u+=x;v+=y;
     const q=field(u,v);stats.foldSamples++;
     const den=x*x+y*y;
     if(!den)return;
     const ratio=(q.jacobian-F-gx*x-gy*y)/den;
     gx+=ratio*x;gy+=ratio*y;
     p=q;
   }
 }
 function pair({x,y,p},j){
   const row=tags[j].get(j?y:x),target=p[1-j];
   if(!row)return;
   const near=row.segments.slice().sort((a,b)=>abs(a.weak-target)-abs(b.weak-target));
   let lo,hi;
   for(const e of near){
     const q=refineEvent(e,j,p[j]);
     if(!q)continue;
     if(q.weak<target&&(!lo||lo.weak<q.weak))lo=q;
     if(q.weak>target&&(!hi||q.weak<hi.weak))hi=q;
     if(lo&&hi)break;
   }
   if(!lo||!hi)return;
   const du=hi.p.exit[0]-lo.p.exit[0],dv=hi.p.exit[1]-lo.p.exit[1];
   const h=hypot(du,dv);
   if(!h)return;
   const nx=-dv/h,ny=du/h;
   const normal=p=>p.dx[j]*nx+p.dy[j]*ny;
   const tangent=p=>p.dx[j]*du+p.dy[j]*dv;
   const l=normal(lo.p),r=normal(hi.p);
   if(l*r<=0||min(abs(l),abs(r))<.05)return;
   const score=min(abs(l),abs(r));
   return {j,lo,hi,nx,ny,du,dv,dl:-tangent(lo.p)/l,dr:-tangent(hi.p)/r,score,target};
 }
 function estimate({x,y,p},j){
   const row=tags[j].get(j?y:x),value=p[1-j];
   let lo,hi;
   for(const q of row.segments){
     if(q.weak<value&&(!lo||q.weak>lo.weak))lo=q;
     if(q.weak>value&&(!hi||q.weak<hi.weak))hi=q;
   }
   if(!lo||!hi)return 0;
   const a=at(lo.a.exit,lo.b.exit,lo.d),b=at(hi.a.exit,hi.b.exit,hi.d);
   const du=b[0]-a[0],dv=b[1]-a[1];
   const rank=q=>abs(q.a.dx[j]*dv-q.a.dy[j]*du);
   return min(rank(lo),rank(hi))/hypot(du,dv);
 }
 function query(q,inverse){
   const first=+(estimate(q,1)>estimate(q,0));
   const output={roots:[],evals:0,choices:0,used:0};
   function evaluate(u,v){output.evals++;return field(u,v);}
   for(const axis of [first,1-first]){
     output.used++;
     const choice=pair(q,axis);
     if(!choice)continue;
     const {j,lo,hi,nx,ny,du,dv,dl,dr,target}=choice;
     output.choices++;
     const t=(target-lo.weak)/(hi.weak-lo.weak);
     // Invert 3z^2-2z^3, one value on each monotone interval.
     const ordered=inverse?inverse(target-lo.weak,hi.weak-target):null;
     const angle=ordered?0:acos(1-2*t)/3;
     const l=lo.p;

     const roots=[],initial=[];
     const seeds=ordered??[angle+2*Math.PI/3,angle-2*Math.PI/3,angle].map(phi=>.5+cos(phi));
     for(const z of seeds){
       const normal=z*(1-z)*((1-z)*dl-z*dr);
       const seed=[l.exit[0]+z*du+nx*normal,l.exit[1]+z*dv+ny*normal];
       initial.push(seed);
       let point=evaluate(...seed);
       for(let i=0;i<=7;i++){
         const error=hypot(point.receiver[0]-q.p[0],point.receiver[1]-q.p[1]);
         if(error<2e-14){
           if(roots.every(p=>hypot(p.u-point.exit[0],p.v-point.exit[1])>1e-8))
             roots.push({...point,u:point.exit[0],v:point.exit[1],i,error});
           break;
         }
         if(i===7||abs(point.jacobian)<1e-15)break;
         point=solve2(evaluate,point,...q.p);
       }
     }
     if(roots.length>=output.roots.length)Object.assign(output,{roots,initial,axis,choice});
     if(roots.length===3&&roots.filter(r=>r.jacobian<0).length===1)return output;
   }
   return output;
 }
 return {query,stats,pair};
}
export function test(frames=ticks){
 let n=0,hits=0,nochart=0,err=0,steps=0,used2=0,bad=0;
 const misses=[],pre={};
 for(const t of frames){
   const f=collect(t),m=build(f);
   let missing=0;
   for(const q of f.pixels){
     n++;
     const {roots,evals,choices,used}=m.query(q);
     steps+=evals;used2+=+(used===2);
     if(roots.length!==3){missing++;misses.push([t,q.x,q.y,choices,roots.length]);nochart+=+!choices;continue;}
     if(!certify(f.model,...q.p,roots,3))bad++;
     hits++;
     err=max(err,...roots.map(r=>r.error));
   }
   for(const [k,v] of Object.entries(m.stats))pre[k]=(pre[k]??0)+v;
   console.log({t,n:f.pixels.length,missing,...m.stats});
 }
 console.log({n,hits,nochart,err,steps,used2,bad,pre,misses:misses.slice(0,10)});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  test(process.argv.length>2?process.argv.slice(2).map(Number):ticks);
