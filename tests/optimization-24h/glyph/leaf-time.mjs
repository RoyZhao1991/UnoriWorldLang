// Internal matching kernel only. The reference and candidate always
// receive the same typed arrays and have to return an identical permutation.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
const root=process.env.WL_GLYPH_DIR,versions=['base','next'];
const load=async dir=>(await import(pathToFileURL(join(root,dir,'runtime/ink-match.js')))).matchInk;
const [base,next]=await Promise.all(versions.map(load));
let seed=771223;
const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
function pair(n,text,aspect){
  const [beforeText,afterText]=text;
  const make=(s,factor)=>{
    const a=new Float32Array(4*n);
    for(let i=0;i<n;i++){
      const gx=rand()**factor;
      a[i*4]=gx;a[i*4+1]=rand();a[i*4+2]=1;a[i*4+3]=Math.floor(gx*s.length);
    }
    return a;
  };
  return [make(beforeText,.87),make(afterText,1.13),{beforeText,afterText,aspect}];
}
const items=[];
for(const n of [8192,12288])for(const [text,aspect] of [[['形','序'],1],[['37','36'],1.8],[['热源101','热源102'],3.25]]){
  const args=pair(n,text,aspect),reference=base(...args);
  assert.deepEqual(next(...args),reference);
  items.push({case:{n,text,aspect},args,reference,base:[],next:[]});
}
function measure(fn,item){
  const at=performance.now();
  const r=fn(...item.args);
  const elapsed=performance.now()-at;
  assert.deepEqual(r,item.reference);
  return elapsed;
}
const start=performance.now();
for(let round=-8;round<96;round++){
  for(const [i,item] of items.entries()){
    for(const name of (round+i)%2===0?versions:versions.slice().reverse()){
      const ms=measure(name==='base'?base:next,item);
      if(round>=0)item[name].push(ms);
    }
  }
  if(performance.now()-start>13500&&round>=15&&round%2===1)break;
}
console.log(JSON.stringify({utc:new Date().toISOString(),node:process.version,ms:performance.now()-start,
  rows:items.map(({args,reference,...rest})=>rest)}));
