import assert from 'node:assert/strict';
import {line} from './main-roles/tests/optimization-24h/spatial/cases.mjs';
import {checkDynamic,invalidation,invalid,weakLine} from './main-roles/tests/optimization-24h/spatial/audit.mjs';
import {pair} from './environment-pair.mjs';
import {same,sha} from './main-roles/tests/optimization-24h/spatial/harness.mjs';
const inferred=text=>text.replace(/^  body .*\n/m,'');
const rows=[];
function audit(text,run,label){
 const duo=pair({text:inferred(text)});
 assert.ok(duo[1].c.report.networks[0].spatial.bodyInference);
 const r=duo[1].c.report.relationCache;
 const guard=r.filter(p=>p.cohort);
 assert.ok(guard.length);
 const record=run(duo);
 same(duo);
 assert.deepEqual(duo[1].counters(),duo[0].counters());
 for(const p of r){
   const at=p.base>>2;
   assert.deepEqual(duo[0].w.i32.subarray(at,at+p.words),duo[1].w.i32.subarray(at,at+p.words));
 }
 const components=[];
 for(const first of guard){
   const {cohort:g}=first;
   const members=r.filter(p=>p.owner===first.owner&&p.index>=first.index&&p.index<=g.through);
   const epochs=new Set(members.flatMap(p=>p.sharedKeys?.map(k=>k.base)??[]));
   assert.equal(members.length,g.sites);
   assert.equal(members.reduce((t,p)=>t+p.inputs,0),g.lanes);
   assert.equal(epochs.size,g.epochs);
   assert.equal(1+2*epochs.size+g.singles,g.extra);
   assert.equal(duo[1].w.i32[g.base>>2],1);
   assert.ok(duo[1].w.i32[g.meter>>2]>0);
   for(const p of members){
    const seen=new Set();
    for(const k of p.sharedKeys??[]){
      for(let j=0;j<k.width;j++){
       const index=k.first+j;
       assert.ok(!seen.has(index));
       seen.add(index);
      }
      assert.ok(k.lane<p.inputs);
      const dep=duo[1].w.i32[k.base>>2];
      assert.ok(dep);
      assert.equal(duo[1].w.i32[(p.base>>2)+1+k.lane],dep);
    }
    if(p.keyLanes)assert.equal(p.inputs,p.keyLanes.length-seen.size+(p.sharedKeys?.length??0));
   }
   components.push({owner:first.owner,guard:g,hits:duo[1].w.i32[g.meter>>2],members});
 }
 rows.push({label,source:sha(inferred(text)),record,components,state:sha(duo[0].state)});
 console.error(label,guard.length);
}
for(const heat of [false,true]){
 const name=heat?'heat':'electric';
 audit(line(6,{heat}),duo=>checkDynamic(duo,6,heat,800),name);
 audit(weakLine(6,heat),duo=>invalid(duo,heat),name+' weak');
}
audit(line(6),invalidation,'invalidation');
console.log(JSON.stringify(rows));
