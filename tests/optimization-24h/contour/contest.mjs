import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {gzipSync,gunzipSync} from 'node:zlib';
const [action,output]=process.argv.slice(2);
const ids=['held','original','reuse','wide','both'];
assert.ok(['measure','proof','audit'].includes(action));
const dir=action==='audit'?null:resolve(process.env.WL_GLYPH_DIR);
const where=k=>k==='held'||k==='original'?dir:join(resolve(process.env.WL_VARIANTS),k);
if(action==='measure'){
  const kernel=resolve('tests/optimization-24h/contour/kernel.mjs');
  let calls,steps;
  const runs=[];
  const rounds=20;
  for(let i=0;i<rounds;i++){
    const samples={};
    const start=Math.floor(i/2)%ids.length;
    const order=[...ids.slice(start),...ids.slice(0,start)];
    if(i%2)order.reverse();
    for(const k of order){
      const r=JSON.parse(execFileSync(process.execPath,[kernel,'child','_',k==='held'?'held':'target'],{
        env:{...process.env,WL_GLYPH_DIR:where(k)},encoding:'utf8'}));
      steps??=r.steps;calls??=r.calls;
      assert.equal(r.calls,calls);assert.deepEqual(r.steps,steps);
      samples[k]={wall:r.wall,cpu:r.cpu};
    }
    runs.push(samples);
    console.log(new Date().toISOString(),i+1,order.join(','));
  }
  writeFileSync(output,gzipSync(JSON.stringify({steps,calls,runs,node:process.version})),{flag:'wx'});
}
if(action==='proof'){
  const source=(path,name)=>readFileSync(join(path,'next/runtime/ink-'+name+'.js'),'utf8');
  const {matchInk:ref}=await import(join(dir,'base/runtime/ink-match.js'));
  const pack=JSON.parse(gunzipSync(readFileSync(process.env.WL_GLYPH_SIGNALS)));
  const decode=(s,T=Float32Array)=>{const data=Buffer.from(s,'base64');return new T(data.buffer,data.byteOffset,data.length/4);};
  const live=pack.calls.map(c=>({
    args:[decode(c.before),decode(c.after),{aspect:c.aspect,beforeText:c.beforeText,afterText:c.afterText}],
    expected:decode(c.result,Uint32Array)
  }));
  let seed=301;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  const cases=[...live];
  for(const n of [8191,8192,8193,12288,26000,65535,65536])for(const levels of [0,1,4,32,512,65536,1e7]){
    const make=()=>Float32Array.from({length:n*4},(_,i)=>
      i%4===3?(levels===32?0:Math.floor(rand()*5)):levels===0?-rand():levels===1?i/n:(1+Math.floor(rand()*levels))/levels);
    const args=[make(),make(),{aspect:rand()*9,beforeText:'泉形态光形',afterText:'山形重光海'}];
    cases.push({args,expected:ref(...args)});
  }
  for(const id of ids.slice(1)){
    const path=where(id),{orderKernel}=await import(join(path,'next/src/ink-order.mjs'));
    const code=source(path,'assignment')+'\n'+source(path,'match').replace(/^export /gm,'')+';return matchInk';
    const limit=65536,{bytes,memBytes}=orderKernel(limit);
    const match=Function('inkOrderLimit','inkOrderProgram',code)(limit,Buffer.from(bytes).toString('base64'));
    for(const {args,expected} of cases)assert.deepEqual(match(...args),expected);
    console.log(id,cases.length,bytes.length,memBytes);
  }
}else{
  const data=JSON.parse(gunzipSync(readFileSync(output)));
  assert.equal(data.runs.length,20);
  assert.equal(data.steps.length,14);
  assert.equal(data.calls,'20154ceca922feb7ce76074a6e454071c6c73dcc5c79059ea5d3bf66c969eced');
  for(const [i,sample] of data.runs.entries()){
    const start=Math.floor(i/2)%ids.length;
    const order=[...ids.slice(start),...ids.slice(0,start)];
    assert.deepEqual(Object.keys(sample),i%2?order.reverse():order);
    for(const k of ids)for(const lane of ['wall','cpu']){
      const times=sample[k][lane];
      assert.ok(times.length===70&&times.every(x=>Number.isFinite(x)&&x>0));
    }
  }
  for(const id of ids){
    const rows=data.runs.map(s=>s[id]);
    const parts=a=>[a[0],a.slice(0,14).reduce((s,x)=>s+x),a.slice(42)];
    const q=x=>{
      const sorted=x.slice().sort((a,b)=>a-b);
      return [.5,.95,.99,1].map(p=>sorted[Math.ceil(p*x.length)-1].toFixed(3)).join('/');
    };
    for(const metric of ['wall','cpu']){
      const p=rows.map(row=>parts(row[metric]));
      const wins=data.runs.filter(r=>Math.max(...r[id][metric].slice(42))<
        Math.max(...r.held[metric].slice(42))).length;
      console.log(id,metric,...[0,1,2].map(i=>q(p.flatMap(v=>v[i]))),'peak wins vs held',wins);
    }
  }
}
