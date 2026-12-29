import assert from 'node:assert/strict';
import {same,sha} from './main-roles/tests/optimization-24h/spatial/harness.mjs';
import {pair,info} from './environment-pair.mjs';
import {workloads} from './shared-workloads.mjs';
import {periodicCases} from './cohort-period.mjs';
import {synthetic} from './cohort-synthetic.mjs';
const pattern=new RegExp(process.env.SELECT);
const rows=[];
function sections(bytes){
 const out=new Map();
 for(let i=8;i<bytes.length;){
  const id=bytes[i++];
  let len=0,shift=0;
  while(true){
   const v=bytes[i++];
   len+=(v&127)<<shift;
   if(v<128)break;
   shift+=7;
  }
  if(id)out.set(id,bytes.subarray(i,i+len));
  i+=len;
  assert.ok(i<=bytes.length);
 }
 return out;
}
for(const item of [...synthetic,...workloads(),...periodicCases()]){
 const {label,program,modes}=item;
 if(!pattern.test(label))continue;
 const duo=pair(program),[never,normal]=duo;
 const [a,b]=duo.map(p=>sections(p.c.wasm));
 assert.deepEqual([...a.keys()],[...b.keys()]);
 const swaps=[];
 for(const id of a.keys()){
   const x=a.get(id),y=b.get(id);
   if(id!==10){assert.deepEqual(x,y);continue;}
   assert.equal(x.length,y.length);
   for(let i=0;i<x.length;i++)if(x[i]!==y[i]){
     assert.equal(x[i-1],0x41); // i32.const
     assert.equal(x[i],2);
     assert.equal(y[i],1);
     assert.equal(x[i+1],0x46); // i32.eq
     swaps.push(i);
   }
 }
 const cert=never.c.report.relationCache.filter(r=>r.cohort).map(r=>r.cohort);
 assert.equal(swaps.length>0,cert.length>0,label);
 assert.deepEqual(normal.c.report.relationCache,never.c.report.relationCache);
 const traces=[];
 for(const controls of modes){
   for(const p of duo){p.state.set(p.initial);p.write(controls);}
   for(let i=0;i<1024;i++){
     for(const p of duo){p.w.X.tick();assert.equal(p.status(),0);}
     same(duo);assert.deepEqual(never.counters(),normal.counters());
     for(const g of cert)for(const p of duo)assert.equal(p.w.i32[g.base>>2],1);
     for(const r of never.c.report.relationCache){
       const base=r.base>>2;
       assert.deepEqual(never.w.i32.subarray(base,base+r.words),normal.w.i32.subarray(base,base+r.words));
     }
   }
   traces.push({controls,stateSha:sha(never.state)});
 }
 rows.push({label,build:duo.map(info),cert,swaps,traces});
 console.error(label,'code bytes changed:',swaps.length,'modes:',traces.length);
}
console.log(JSON.stringify(rows));
