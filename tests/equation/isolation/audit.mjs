import {rgb} from '../../branches/precision.mjs';
import assert from 'node:assert/strict';
import {compileMap} from '../../../src/equation-isolation.mjs';
import {four,cubic,optical,populate,propose} from './samples.mjs';
import {refine} from './refine.mjs';
const {abs,min,max,sqrt}=Math;
const pct=(v,p)=>v.slice().sort((a,b)=>a-b)[Math.ceil(v.length*p)-1];
const dist=v=>({mean:v.reduce((a,b)=>a+b,0)/v.length,
  p50:pct(v,.50),p95:pct(v,.95),p99:pct(v,.99),max:max(...v)});
function tally(rows){
 const costs=rows.map(r=>r.cost.boxes+r.cost.points);
 return {calls:dist(costs),zero:costs.filter(v=>!v).length,
   complete:rows.filter(q=>q.state==='complete').length,missing:rows.filter(q=>q.state==='missing').length,
   unresolved:rows.filter(q=>q.state==='unresolved').length,
   ...Object.fromEntries(['points','boxes','lookups','active','cheap','duplicates','rejected'].map(k=>
    [k,rows.reduce((a,r)=>a+r.cost[k],0)/rows.length]))};
}
function tests(){
 const ca=compileMap(cubic(),{nx:32,ny:24}),db=compileMap(four(),{nx:32,ny:32});
 const a=[-1,-.2],b=[0,0],c=[1,.2],d=2/(3*sqrt(3));
 const small=1e-5;
 const cases=[
  ['lostPair',ca,[0,0],[a],{},'missing',3,2],
  ['all',ca,[0,0],[a,b,c],{},'complete',3,0],
  ['duplicated',ca,[0,0],[a,a,a,c],{},'missing',3,1],
  ['invalidProposal',ca,[0,0],[[1e6,0],[0,.9]],{},'missing',3,3],
  ['empty',db,[-.5,.1],[],{},'complete',0,0],
  ['four',db,[.3125,.1875],[[.5,.5],[-.5,.5]],{},'missing',4,2],
  ['near',db,[small*small+.0625,.25-.25*small*small],[[small,.5]],{},'missing',4,3],
  ['foldInside',ca,[d-1e-10,0],[],{},'missing',3,3],
  ['foldOutside',ca,[d+1e-10,0],[],{},'missing',1,1],
  ['budget',ca,[d-1e-10,0],[],{limit:4},'unresolved'],
  ['double',db,[.25,1],[],{limit:256},'unresolved'],
  ['boundary',ca,[6,0],[],{limit:256},'unresolved'],
  ['critical',ca,[d,0],[],{limit:256},'unresolved']
 ];
 return cases.map(([name,g,p,seeds,params,state,count,n])=>{
   const q=g.query(p,seeds,params);assert.equal(q.state,state,name);
   if(state!=='unresolved'){assert.equal(q.roots.length,count,name);assert.equal(q.missing.length,n,name);}
   return {name,state:q.state,count:q.uncertain.length?null:q.roots.length,missing:q.uncertain.length?null:q.missing.length,
    signs:q.roots.map(r=>r.orientation),rejected:q.cost.rejected,duplicates:q.cost.duplicates,calls:q.cost.points+q.cost.boxes};
 });
}
function measure(kind){
 const cases=populate(kind);
 const raw=[],assisted=[],cold=[],oneLess=[],pre=[],solve=[],initial=[];
 let count=0,failed=0,maxColorError=0;
 const config=kind==='light'?{nx:176,ny:40,bins:192}:{nx:32,ny:32};
 for(const t of new Set(cases.map(q=>q.t))){
   const m=kind==='light'?optical(t):kind==='four'?four():cubic();
   const a=compileMap(m,config);pre.push(a.stats);
   for(const {p,expected,id,rgb:linear} of cases.filter(q=>q.t===t)){
     const {proposals,evals}=propose(m,a,p);
     const q=a.query(p),z=a.query(p,proposals),y=a.query(p,[],{cold:true});
     // A cap on proposal length is chosen before consulting the reference.
     // A nonempty fibre of cardinality > 1 cannot be covered by one seed.
     const partial=a.query(p,proposals.slice(0,1));
     for(const r of [q,z,y,partial]){
       assert.notEqual(r.state,'unresolved',JSON.stringify({p,id,cost:r.cost}));
       assert.equal(r.roots.length,expected,JSON.stringify({p,id}));
     }
     if(expected>1)assert.equal(partial.state,'missing');
     count+=q.roots.length;
     let steps=0;const paths=[];
     for(const box of q.roots){
       const result=refine(m,p,box);steps+=result.evals;failed+=+!result.ok;
       if(result.ok&&linear)paths.push(result.path);
     }
     if(linear){
       assert.equal(paths.length,expected);
       maxColorError=max(maxColorError,...rgb(paths,p).map((v,i)=>abs(v/linear[i]-1)));
     }
     solve.push(steps);initial.push(evals);raw.push(q);assisted.push(z);cold.push(y);
     if(expected>1)oneLess.push(partial);
   }
 }
 assert.ok(!failed&&maxColorError<.01);
 return {n:cases.length,count,config,...(kind==='light'?{maxColorError}:{}),pre:{maps:pre.length,intervalCalls:pre.reduce((a,g)=>a+g.boxes+g.points,0)},
  cold:tally(cold),cached:tally(raw),proposals:tally(assisted),proposalEvals:dist(initial),
  withAtMostOne:{n:oneLess.length,...tally(oneLess)},fromBoxes:{cpuEvals:dist(solve),failed}};
}
export function audit(){
 const summary={cases:tests()};
 for(const name of ['cubic','four','light'])summary[name]=measure(name);
 return summary;
}
