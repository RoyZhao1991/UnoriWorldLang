// Each sample launches a fresh Node process with only the selected compiler.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpus,release} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
const root=resolve('hold');
const script=fileURLToPath(import.meta.url);
const clock=()=>performance.now();
if(process.argv[2]==='--worker'){
  const project=process.argv[3],spec=JSON.parse(readFileSync(0,'utf8'));
  const file=spec.file??resolve(root,'mem/main.wl');
  const t0=clock();
  const {compile,defaultRead}=await import(pathToFileURL(resolve(project,'src/compile.mjs')));
  const t1=clock();
  const c=compile(file,{readFile:p=>p===file?spec.text:defaultRead(p)});
  const t2=clock();
  const mod=new WebAssembly.Module(c.wasm);
  const t3=clock();
  const {exports:X}=new WebAssembly.Instance(mod);
  X.init();
  const t4=clock();
  X.tick();
  const t5=clock();
  const w=new Int32Array(X.memory.buffer);
  if(c.meta.state['main.status'])assert.equal(w[c.meta.state['main.status'].addr>>2],0);
  assert.deepEqual(c.diags.json(),[]);
  const {createHash}=await import('node:crypto');
  const stateSha=createHash('sha256').update(Buffer.from(X.memory.buffer).subarray(...c.meta.stateRange)).digest('hex');
  console.log(JSON.stringify({import:t1-t0,compile:t2-t1,wasm:t3-t2,init:t4-t3,tick:t5-t4,ready:t5-t0,
    phases:c.ms,stateSha,bytes:c.wasm.length,memory:X.memory.buffer.byteLength,peakRssKiB:process.resourceUsage().maxRSS}));
}else{
  const {variants,names}=await import('./variants.mjs');
  const {workloads}=await import('./cases.mjs');
  const select=new RegExp(process.env.SELECT??'^(afterheat-active|charge-relay|electric-8|heat-6|rail-5)$');
  const rounds=Number(process.env.REPEATS??8);
  const out={utcStart:new Date(),platform:process.platform,arch:process.arch,
    cpu:cpus()[0].model,os:release(),node:process.version,
    compiler:variants,timeUnit:'ms',rounds,order:'new-old, old-new, old-new, new-old, cycle',cases:[]};
  const reverse=process.argv.includes('--reverse');
  if(reverse)out.order='old-new, new-old, new-old, old-new, cycle';
  const projects=names;
  const median=list=>{const s=list.slice().sort((a,b)=>a-b);return (s[list.length>>1]+s[(list.length-1)>>1])/2;};
  for(const {label,program} of workloads()){
    if(!select.test(label))continue;
    const raw=[[],[]];
    for(let r=0;r<rounds;r++){
      for(const j of ((r%4===0||r%4===3)!==reverse)?[1,0]:[0,1]){
        const start=clock();
        const p=spawnSync(process.execPath,[script,'--worker',projects[j]],{input:JSON.stringify(program),encoding:'utf8'});
        const elapsed=clock()-start;
        assert.equal(p.status,0,p.stderr);
        raw[j].push({...JSON.parse(p.stdout),elapsed});
      }
      assert.equal(raw[0][r].stateSha,raw[1][r].stateSha);
      assert.equal(raw[0][r].memory,raw[1][r].memory);
    }
    const keys=['import','compile','wasm','init','tick','ready','elapsed','peakRssKiB'];
    const summary=raw.map(samples=>Object.fromEntries(keys.map(k=>[k,median(samples.map(s=>s[k]))])));
    console.error(label,'median ms to first state',summary.map(s=>s.ready.toFixed(2)),'total process',summary.map(s=>s.elapsed.toFixed(2)));
    out.cases.push({label,raw,summary});
  }
  console.log(JSON.stringify({...out,utcEnd:new Date()}));
}
