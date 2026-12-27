// Non-gating CPU microbenchmark. Run separately from GPU comparisons.
// Both APIs return the same count and sum via their public interfaces.
// The earlier host implementation returns cloned rows and the standard
// library reads immutable values in Wasm. These have different costs.
import assert from 'node:assert/strict';
import {cpus} from 'node:os';
import {build} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {createLineage} from '../runtime/lineage.js';

const n=Number(process.env.ROOTS??512);
const samples=Number(process.env.SAMPLES??25);
assert.ok(Number.isInteger(n)&&n>=4&&n<=4096&&!(n&(n-1)));
assert.ok(Number.isInteger(samples)&&samples>=5&&samples<=1000);
const source=`use g from "std/lineage" with {RECORDS:${2*n},EDGES:${2*n},BINDINGS:${n}}
const N:i32=${n}
output roots:i32=0
output total:f32=0.0
output matched:i32=0
on start{
  for i in 0..N {
    g.origin(i+1,i+1000,f32(i+1))
    g.bind(i+1,g.View{scene:7,kind:g.PARTICLE,key:i,generation:2})
  }
  for j in 0..N-1{
    let k=2*j+1
    g.merge(N+j+1,k,k+1,1,g.get(k).value+g.get(k+1).value)
  }
}
on tick(_dt){
  roots=g.origins(2*N-1)
  total=0.0
  matched=0
  for i in 0..roots{
    let id=g.result(i)
    let v=g.locate(id,7,0)
    if g.resolve(v)==id{matched+=1}
    total+=g.get(id).value
  }
}`;
const c=build(source);
const w=instantiate(c);
w.init();
const prior=createLineage();
for(let i=0;i<n;i++)prior.add({id:String(i+1),source:String(i+1000),value:i+1,
  views:[{scene:'7',kind:'particle',key:i,generation:2}]});
for(let j=0;j<n-1;j++){
  const k=2*j+1;
  prior.merge([String(k),String(k+1)],{id:String(n+j+1),
    value:prior.get(String(k)).value+prior.get(String(k+1)).value},'1');
}
const seed=String(2*n-1);
function host(){
  const origins=prior.origins(seed);
  let matched=0,total=0;
  for(const row of origins){
    if(prior.resolve(row.views[0])===row.id)matched++;
    total+=row.value;
  }
  return [origins.length,matched,total];
}
const ports=['main.roots','main.matched','main.total'].map(name=>c.meta.state[name].addr>>2);
function wl(){w.tick();return [w.i32[ports[0]],w.i32[ports[1]],w.f32[ports[2]]];}
const expect=[n,n,n*(n+1)/2];
const times={host:[],wl:[]};
for(let j=-6;j<samples;j++){
  for(const run of j%2?[host,wl]:[wl,host]){
    const t=performance.now(),result=run(),elapsed=performance.now()-t;
    assert.deepEqual(result,expect);
    if(j>=0)times[run.name].push(elapsed);
  }
}
function summary(values){
  const a=values.slice().sort((x,y)=>x-y);
  const p=f=>a[Math.ceil(f*a.length)-1];
  return {median:p(.5),p95:p(.95),p99:p(.99),values};
}
console.log(JSON.stringify({
  cpu:cpus()[0].model,node:process.version,units:'ms',samples,
  task:'All roots of a balanced binary merge, resolve the matching generation of each binding, sum source values',
  limits:'Warm CPU query only. The host returns cloned snapshots. WL follows indices, with a reusable traversal queue. No GPU or rendering.',
  expected:{roots:n,matched:n,sum:expect[2]},records:2*n-1,edges:2*n-2,bindings:n,
  compileMs:c.ms.total,wasmBytes:c.wasm.byteLength,wasmMemoryBytes:w.i32.byteLength,
  host:summary(times.host),wl:summary(times.wl)
},null,2));
