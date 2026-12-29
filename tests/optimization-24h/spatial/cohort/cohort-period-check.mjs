import assert from 'node:assert/strict';
import {pair,info} from './environment-pair.mjs';
import {same,sha} from './main-roles/tests/optimization-24h/spatial/harness.mjs';
import {periodicCases} from './cohort-period.mjs';
const rows=[];
for(const {label,program,modes} of periodicCases()){
 const duo=pair(program),[a,b]=duo;
 const first=b.c.report.relationCache.find(r=>r.cohort);
 assert.ok(first);
 const meter=first.cohort.meter>>2,read=()=>b.w.i32[meter];
 for(const m of modes){
   for(const p of duo){p.state.set(p.initial);p.write(m);}
   const counts=[];
   for(let i=0;i<1024;i++){
     const before=read();
     for(const p of duo){p.w.X.tick();assert.equal(p.status(),0);}
     same(duo);assert.deepEqual(a.counters(),b.counters());
     if(i>0)assert.equal(read()-before,i%m.period?1:0);
     counts.push(read()-before);
   }
   rows.push({label,m,hitsPostFirst:counts.slice(1).reduce((s,x)=>s+x,0),stateSha:sha(a.state)});
 }
}
console.log(JSON.stringify(rows));
