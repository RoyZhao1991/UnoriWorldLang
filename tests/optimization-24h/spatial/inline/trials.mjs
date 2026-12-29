import assert from 'node:assert/strict';
import {cpus,release} from 'node:os';
import {stack,variants} from './variants.mjs';
import {workloads,verifySpectrum} from './cases.mjs';
import {src,mem} from '../../../util.mjs';
import {sha} from '../harness.mjs';
const rounds=Number(process.env.REPEATS??8);
const reverse=process.argv.includes('--reverse'),audit=process.argv.includes('--audit');
const out={utcStart:new Date(),node:process.version,cpu:cpus()[0].model,os:release(),
  project:variants,
  rounds:audit?0:rounds,reverse,unit:'ms',cases:[]};
const order=r=>(r%4===0||r%4===3)!==reverse?[1,0]:[0,1];
const med=list=>{const s=list.slice().sort((a,b)=>a-b);return (s[list.length>>1]+s[(list.length-1)>>1])/2;};
function code(wasm){
  const sections=[wasm.subarray(0,8)];
  for(let i=8;i<wasm.length;){
    const start=i,id=wasm[i++];
    let n=0,shift=0;
    do{n+=(wasm[i]&127)*2**shift;shift+=7;}while(wasm[i++]&128);
    i+=n;assert.ok(i<=wasm.length);
    if(id)sections.push(wasm.subarray(start,i));
  }
  return Buffer.concat(sections);
}
const select=process.env.SELECT?new RegExp(process.env.SELECT):null;
function trial({label,program,bands}){
  if(select&&!select.test(label))return;
  const file=program.file??mem;
  const opts=src(program.text,{[file]:program.text});
  const raw=[[],[]];
  const results=[];
  function sample(j,full){
    global.gc?.();
    const t=performance.now();
    const c=variants[j].compile(file,opts);
    const wall=performance.now()-t;
    assert.deepEqual(c.diags.json(),[]);
    const stamp={wasm:sha(code(c.wasm)),wgsl:sha(c.wgsl),ir:c.ir.stats};
    if(!full){
      assert.deepEqual(stamp,results[j].build);
      raw[j].push({wall,...c.ms});
      return;
    }
    const w=variants[j].instantiate(c);w.init();
    const state=Buffer.from(w.X.memory.buffer).subarray(...c.meta.stateRange);
    let digest='';
    for(let t=0;t<256;t++){w.tick();if(bands)verifySpectrum(bands,w,t+1);digest+=sha(state);}
    const result={build:stamp,memory:w.X.memory.buffer.byteLength,stateSha:sha(digest)};
    results[j]=result;
  }
  for(const j of order(1))sample(j,true);
  if(stack){
    assert.equal(results[0].stateSha,results[1].stateSha);
    assert.equal(results[0].memory,results[1].memory);
  }else assert.deepEqual(results[0],results[1]);
  if(!audit)for(let r=0;r<rounds;r++)for(const j of order(r))sample(j,false);
  const summary=audit?null:['wall','optimize'].map(k=>{
    const ratios=raw[0].map((a,i)=>a[k]/raw[1][i][k]);
    return {stage:k,ms:raw.map(v=>med(v.map(s=>s[k]))),pairedMedian:med(ratios),wins:ratios.filter(v=>v>1).length};
  });
  out.cases.push({label,source:sha(program.text),results,raw,summary});
  console.error(label,summary?.map(s=>s.stage+' '+s.ms.map(v=>v.toFixed(1)).join('/')+' median '+s.pairedMedian.toFixed(3)).join(', ')??'ok');
}
for(const item of workloads())trial(item);
console.log(JSON.stringify({...out,utcEnd:new Date()}));
