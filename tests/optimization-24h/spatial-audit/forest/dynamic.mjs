import assert from 'node:assert/strict';
import {build} from '../cohort-portable-proof/main-roles/tests/optimization-24h/spatial/harness.mjs';
import {line} from '../cohort-portable-proof/main-roles/tests/optimization-24h/spatial/cases.mjs';
import {checkDynamic} from '../cohort-portable-proof/main-roles/tests/optimization-24h/spatial/audit.mjs';
function run(n,heat){
 const text=line(n,{heat}),p=build({text}),base=build({text},{off:true});
 const record=p.c.report.solutionCache.find(r=>r.stage==='factor');
 const plan=p.c.report.networks[0];
 const sys=plan.systems[0],order=sys.steps.map(s=>s.pivot);
 const step=p.c.prog.fns.find(x=>'main.'+x.name===record.owner);
 const factor=p.c.prog.fns.find(x=>x.name===record.entry);
 const source=step.body.body.filter(s=>s.k==='let'&&s.e.k==='member'&&s.e.name==='gain');
 const edges=sys.links.map(k=>plan.relations.find(r=>r.name===k));
 assert.ok(source.length===edges.length&&edges.length===record.inputs);
 const slots=edges.flatMap(({from,to},i)=>{
  const ai=order.indexOf(from),bi=order.indexOf(to);
  if(ai<0||bi<0)return [];
  const j=factor.params.findIndex(p=>p.name===source[i].name);
  assert.ok(j>=0);
  return [{a:Math.min(ai,bi),b:Math.max(ai,bi),j}];
 });
 assert.equal(slots.length,n*(n-1)/2);
 assert.equal(new Set(slots.map(r=>r.j)).size,slots.length);
 const data=new Float32Array(p.w.X.memory.buffer,record.base+4,record.inputs);
 let misses=0,eligible=0,split=0,changed=0,last;
 const original=p.step.bind(p);
 p.step=patch=>{
   const a=p.w.i32[record.base>>2];
   const r=original(patch);
   if(p.w.i32[record.base>>2]===a)return r;
   misses++;
   const degree=Array(n).fill(0),signature=[];
   for(const {a,b,j} of slots){
    const v=data[j];assert.ok(Number.isFinite(v)&&v>=0&&!Object.is(v,-0));
    if(v!==0){degree[a]++;signature.push(a+':'+b)}
   }
   const next=signature.join(',');
   if(last!==undefined&&last!==next)changed++;
   last=next;
   if(degree.every(q=>q<=1)){
    eligible++;
    if(signature.length<n-1)split++;
   }
   return r;
 };
 const oracle=checkDynamic([base,p],n,heat,800);
 assert.equal(misses,oracle.factorizations);
 return {n,heat,misses,eligible,split,changed,slots,plan:plan.factorReuse,oracle};
}
const rows=[];
for(const heat of [false,true]){rows.push(run(6,heat));console.error(rows.at(-1).misses,rows.at(-1).eligible);}
console.log(JSON.stringify(rows));
