import assert from 'node:assert/strict';
import {pair,info} from './environment-pair.mjs';
import {synthetic} from './cohort-synthetic.mjs';
import {same,sha} from './main-roles/tests/optimization-24h/spatial/harness.mjs';
const rows=[];
for(const {label,program,modes} of synthetic){
 const duo=pair(program);
 const [a,b]=duo;
 const g=b.c.report.relationCache.find(r=>r.cohort)?.cohort;
 if(label==='guarded')assert.ok(g);
 const read=()=>g?b.w.i32[g.meter>>2]:0;
 for(const m of modes){
   for(const p of duo){p.state.set(p.initial);p.write(m);}
   let hits=0,worst=0;
   for(let i=0;i<1024;i++){
     const before=read();
     for(const p of duo){p.w.X.tick();assert.equal(p.status(),0);}
     same(duo);assert.deepEqual(a.counters(),b.counters());
     if(i!==0)hits+=read()-before;
     if(label==='guarded'){
       const v=a.link.api.read(),s=i%2?-1:1,gain=m.churn&&s>0?0.25:0.5;
       // Independent closed form. (I+g L_K5) x = s e0.
       const x=s*gain/(1+5*gain);
       assert.equal(v.gain,gain);
       worst=Math.max(worst,Math.abs(v.potentials[0]-s*(1+gain)/(1+5*gain)),
         ...[...v.potentials.slice(1),v.last,v.current].map(z=>Math.abs(z-x)));
     }
   }
   if(label==='guarded')assert.equal(hits,m.churn?0:1023);
   assert.ok(worst<1e-6);
   rows.push({label,m,g,hitsAfterFirst:hits,worst,stateSha:sha(a.state),builds:duo.map(info)});
 }
}
console.log(JSON.stringify(rows));
