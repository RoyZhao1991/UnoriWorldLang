// CPU-only measurements of standalone WorldLang programs. Compares equal
// logical workloads. No browser frame rate or GPU memory claim follows.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {cpus} from 'node:os';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ROOT,overlay} from './util.mjs';

const ticks=Number(process.env.SAMPLES??120);
const rounds=Number(process.env.ROUNDS??8);
assert.ok(Number.isSafeInteger(ticks)&&ticks>0&&Number.isSafeInteger(rounds)&&rounds>0);
function stats(samples){
  const v=[...samples].sort((a,b)=>a-b);
  const at=q=>+v[Math.ceil(q*v.length)-1].toFixed(6);
  return {n:v.length,median:at(.5),p95:at(.95),p99:at(.99)};
}
function make(id,reference){
  const path=join(ROOT,'acceptance','03',id+'.wl');
  const index=id==='03.07';
  // LAYERS=1 forces the top layer's full traversal for both query types.
  const original=readFileSync(path,'utf8');
  const code=reference&&index?original.replace('CELL:4.0','CELL:4.0,LAYERS:1'):original;
  if(reference&&index)assert.notEqual(code,original);
  const start=performance.now();
  const c=compile(path,{readFile:overlay({[path]:code}),opt:index||!reference});
  const compiled=performance.now()-start;
  const p=instantiate(c);
  const at=k=>c.meta.state[id+'.'+k].addr>>2;
  const signature=()=>{
    if(!index)return p.hash();
    const n=p.i32[at('visible')];
    const i=at('idx.hits');
    return {nearby:p.i32[at('nearby')],visible:[...p.i32.subarray(i,i+n)].sort((a,b)=>a-b)};
  };
  const samples=[],starts=[];
  function bench(){
    let t=performance.now();
    p.init();
    starts.push(performance.now()-t);
    for(let k=0;k<ticks;k++){
      t=performance.now();
      p.tick();
      samples.push(performance.now()-t);
    }
  }
  const report=()=>({compileMs:+compiled.toFixed(5),wasmBytes:c.wasm.length,
    memoryBytes:p.i32.byteLength,startMs:stats(starts),tickMs:stats(samples),
    ...(index?{lastTick:{sphereTested:p.i32[at('tested')],viewTested:p.i32[at('idx.evaluated')]}}:{})});
  return {p,signature,bench,report};
}
const workloads={};
for(const id of ['03.04','03.05','03.06','03.07','03.08']){
  const ref=make(id,true),fast=make(id,false);
  ref.p.init();fast.p.init();
  for(let n=0;n<ticks;n++){
    ref.p.tick();fast.p.tick();
    assert.deepEqual(fast.signature(),ref.signature(),id+' mismatch at tick '+(n+1));
  }
  for(let j=0;j<rounds;j++){
    for(const sample of j%2===0?[ref,fast]:[fast,ref])sample.bench();
  }
  const baseline=ref.report(),current=fast.report();
  workloads[id]={reference:id==='03.07'?'linear layer traversal':'compiler -O0',
    verifiedTicks:ticks,baseline,current,medianRatio:+(baseline.tickMs.median/current.tickMs.median).toFixed(3)};
}
console.log(JSON.stringify({cpu:cpus()[0].model,node:process.version,ticks,rounds,
  measure:'Wasm tick only, including dynamic updates, no view or rendering',workloads},null,2));
