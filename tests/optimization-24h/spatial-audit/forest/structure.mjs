// Pure arithmetic audit. Uses the production symbolic ordering, no generated
// solver modifications. "updates" count Schur edges, never actual throughput.
import {planNetwork} from '../cohort-portable-proof/main-roles/src/network-plan.mjs';
import {factorChoice} from '../cohort-portable-proof/main-roles/src/network-factors.mjs';
import assert from 'node:assert/strict';
const f=Math.fround,positiveOrZero=x=>Number.isFinite(x)&&x>=0&&!Object.is(x,-0);
function graph(n){
 const ids=Array.from({length:n},(_,i)=>'u'+i);
 const nodes=[{name:'fixed',fixed:true},...ids.map(name=>({name,fixed:false}))];
 const links=ids.flatMap((a,i)=>['fixed',...ids.slice(i+1)].map(b=>({name:a+'_'+b,a,b})));
 const plan=planNetwork({nodes,links});
 assert.equal(plan.components.length,1);
 const {steps}=plan.components[0],unknown=new Set(ids);
 const gains=new Map(links.map(l=>[l.name,1]));
 const chosen=factorChoice({steps,unknown,storage:unknown,gains});
 const order=steps.map(s=>s.pivot);
 const toRow=x=>x==='fixed'?n:order.indexOf(x);
 const sequence=steps.map(s=>s.neighbors.map(toRow));
 const pairs=sequence.map((row,i)=>row.filter(j=>j!==n).map(j=>[i,j]));
 const canSkip=pairs.reduce((t,row)=>t+row.length*(row.length-1)/2,0);
 assert.equal(canSkip,n*(n-1)*(n-2)/6);
 assert.equal(chosen.updates,canSkip+n*(n-1)/2);
 return {n,sequence,pairs,links:links.length,chosen,canSkip};
}
const gates=[];
for(const n of [2,3,4,5,6,8,10,12,16,24,31]){
 const g=graph(n);
 gates.push({n,candidates:g.links,pairTests:g.pairs.flat().length,old:g.chosen.updates,skip:g.canSkip,
   remaining:g.chosen.updates-g.canSkip,existingSkip:g.chosen.skip});
}
const g=graph(6),n=g.n,slots=g.pairs.flat();
function allowed(matrix,storage=true){
 if(!storage)return false;
 for(let i=0;i<n;i++){
  if(!(matrix[i][n]>0&&Number.isFinite(matrix[i][n])))return false;
  let positive=0;
  for(let j=i+1;j<n;j++){
   const x=matrix[i][j];
   if(!positiveOrZero(x)||x>0&&++positive>1)return false;
  }
 }
 return true;
}
// The reference retains every candidate and performs exactly one f32
// rounding per division/product/sum. Other RHS operations are untouched.
function factor(input,fast){
 const a=input.map(row=>[...row]),saved=[];
 let bad=false,updates=0;
 for(let i=0;i<n;i++){
  const row=g.sequence[i],x=row.map(j=>a[i][j]);
  const sum=x.reduce((s,v)=>f(s+v));
  if(!Number.isFinite(sum)||!(sum>0))bad=true;
  const r=x.map(v=>f(v/sum));
  saved.push(sum,...r);
  for(let p=0;p<x.length;p++)for(let q=p+1;q<x.length;q++){
   const j=row[p],k=row[q];
   if(fast&&j!==n&&k!==n)continue;
   updates++;
   const low=x[p]<x[q]?x[p]:x[q];
   const high=x[p]>x[q]?r[p]:r[q];
   const w=f(low*high);
   if(low>0&&w===0)bad=true;
   const u=Math.min(j,k),v=Math.max(j,k);
   a[u][v]=f(a[u][v]+w);
  }
 }
 return {status:bad?3:0,coeffs:new Uint32Array(Float32Array.from(saved).buffer),updates};
}
function compare(m){
 const a=factor(m,false),b=factor(m,true);
 assert.equal(a.status,b.status);
 if(!a.status)assert.deepEqual(a.coeffs,b.coeffs);
 assert.equal(a.updates-b.updates,g.canSkip);
 return a.status;
}
const make=(test,weight=1,storage=1)=>Array.from({length:n},(_,i)=>Array.from({length:n+1},(_,j)=>
  j===n?storage:j>i&&test(i,j)?weight:0));
function components(m){
 const parent=Array.from({length:n},(_,i)=>i);
 const root=x=>parent[x]===x?x:root(parent[x]);
 for(const [i,j] of slots)if(m[i][j]>0)parent[root(i)]=root(j);
 return new Set(parent.map(root)).size;
}
const byComponents=Array.from({length:n+1},()=>({count:0,eligible:0}));
let total=0,eligible=0,disconnected=0;
for(let mask=0;mask<1<<slots.length;mask++){
 const m=make(()=>false);
 for(let i=0;i<slots.length;i++){
   const [a,b]=slots[i];m[a][b]=(mask>>i)&1;
 }
 total++;
 const bins=byComponents[components(m)];bins.count++;
 if(allowed(m)){
   compare(m);eligible++;bins.eligible++;
   if(components(m)>1)disconnected++;
 }
}
assert.equal(eligible,720);
const results=[];
function test(label,m,ok,storage=true){
 const legal=allowed(m,storage);
 assert.equal(legal,ok,label);
 results.push({label,eligible:legal,components:components(m),status:legal?compare(m):'original'});
}
const chain=(i,j)=>j===i+1;
test('chain',make(chain),true);
test('broken chain',make((i,j)=>chain(i,j)&&i!==2),true);
test('two disjoint interleaved rows',make((i,j)=>j===i+2),true);
test('star, centre last',make((i,j)=>j===n-1),true);
test('star, centre first',make((i,j)=>!i),false);
test('loop closed by local override',make((i,j)=>chain(i,j)||(!i&&j===n-1)),false);
test('everybody interacts',make(()=>true),false);
test('ordinary, no positive storage proof',make(chain),false,false);
test('disconnected and storage missing',make(()=>false,1,0),false);
for(const x of [-0,-1,NaN,Infinity,-Infinity]){
 const m=make(chain);m[1][4]=x;
 test(Object.is(x,-0)?'minus zero':String(x),m,false);
}
const signed=make(chain);signed[1][4]=-0;
assert.notDeepEqual(factor(signed,false).coeffs,factor(signed,true).coeffs,
 'omitting the negative zero guard must be demonstrably wrong');
const u=make(chain,2**-149,2**125);
test('subnormal ratio on weak unknown edge',u,true);
const overflow=make(chain,f(3e38),f(3e38));test('finite rows, overflowing sums',overflow,true);
const child=make(chain,2**-149,2**-149);
test('underflow in retained fixed-edge term',child,true);
let s=137;
function random(){s=(Math.imul(s,1664525)+1013904223)>>>0;return s}
let ok=0,bad=0;
function gain(){return f((1+random()/2**32)*2**(random()%272-149));}
for(let rep=0;rep<8192;rep++){
 const m=make(()=>false);
 for(let i=0;i<n;i++){
  m[i][n]=gain();
  const j=i+1+random()%(n-i);
  if(j<n)m[i][j]=gain();
 }
 assert.ok(allowed(m));
 if(compare(m))bad++;else ok++;
}
console.log(JSON.stringify({gates,total,eligible,disconnected,byComponents,results,random:{ok,bad}}));
