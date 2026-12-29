// Same compiler path, single fresh Node process per measurement, ordered
// Williams crossover. Stage clocks are an additional, disjoint experiment.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,cpSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {tmpdir,cpus,release} from 'node:os';
import {createHash} from 'node:crypto';
const hash=x=>createHash('sha256').update(x).digest('hex');
const profile=process.argv.includes('--stages');
const total=({user,system})=>(user+system)*.001;
function mark(){
  const thread=process.threadCpuUsage(),cpu=process.cpuUsage();
  const wall=performance.now();
  return {wall,thread:total(thread),cpu:total(cpu)};
}
const delta=(a,b)=>Object.fromEntries(Object.keys(a).map(k=>[k,b[k]-a[k]]));
if(process.argv[2]==='--worker'){
  const {file,text}=JSON.parse(readFileSync(0,'utf8'));
  const path=pathToFileURL(resolve(process.argv[3],'src/compile.mjs'));
  const use=process.resourceUsage();
  const first=mark();
  const {compile,defaultRead}=await import(path);
  const imported=mark();
  const stages=[];
  if(profile){
    let later=imported;
    globalThis.onStage=name=>{
      const current=mark();
      stages.push({name,...delta(later,current)});
      later=current;
    };
  }
  const c=compile(file,{readFile:p=>p===file?text:defaultRead(p)});
  const compiled=mark();
  const mod=new WebAssembly.Module(c.wasm);
  const loaded=mark();
  const {exports:X}=new WebAssembly.Instance(mod);
  X.init();X.tick();
  const tick=mark();
  const end=process.resourceUsage();
  const counters=Object.fromEntries(['minorPageFault','majorPageFault','voluntaryContextSwitches','involuntaryContextSwitches'].map(k=>[k,end[k]-use[k]]));
  assert.deepEqual(c.diags.json(),[]);
  const bytes=Buffer.from(X.memory.buffer);
  const product={wasm:hash(c.wasm),wgsl:hash(c.wgsl),bytes:c.wasm.length,memory:bytes.byteLength,state:hash(bytes.subarray(...c.meta.stateRange))};
  console.log(JSON.stringify({product,ready:delta(first,tick),load:delta(first,imported),compile:delta(imported,compiled),
    wasm:delta(compiled,loaded),firstTick:delta(loaded,tick),phases:c.ms,stages,counters,peakRssKiB:end.maxRSS}));
}else{
  const {example}=await import('../harness.mjs');
  const app=example('skerry'),input=JSON.stringify(app);
  const labels=['hold','reuse','reuse-authored','reuse-partial'];
  const changes=['src/opt.mjs','src/mesh.mjs'];
  const choices=labels.map(label=>changes.map(name=>readFileSync(resolve(label,name))));
  const runs=Number(process.env.REPEATS??(profile?8:32));
  const sequence=Array.from({length:4},(_,i)=>[0,1,3,2].map(k=>(k+i)%4));
  const samples=labels.map(()=>[]);
  const out={utc:new Date(),node:process.version,cpu:cpus()[0].model,os:release(),profile,source:hash(app.text),
    labels,choices:choices.map(row=>row.map(hash)),changes,sequence,planned:runs,samples};
  const base=mkdtempSync(resolve(tmpdir(),'wl-cold-profile-'));
  let reference;
  try{
    cpSync('hold',base,{recursive:true});
    if(profile){
      const p=resolve(base,'src/compile.mjs');
      const original=readFileSync(p,'utf8'),target='ms[k] = +(performance.now() - t).toFixed(1);';
      assert.equal(original.split(target).length,2);
      writeFileSync(p,original.replace(target,target+' globalThis.onStage(k);'));
    }
    for(let round=0;round<runs;round++){
      if(process.env.DEADLINE&&Date.now()+12000>Number(process.env.DEADLINE)*1000)break;
      for(const j of sequence[round%4]){
        changes.forEach((name,i)=>writeFileSync(resolve(base,name),choices[j][i]));
        const argv=[fileURLToPath(import.meta.url),'--worker',base];
        if(profile)argv.push('--stages');
        const started=Date.now();
        const child=spawnSync(process.execPath,argv,{input,encoding:'utf8'});
        const elapsed=Date.now()-started;
        assert.equal(child.status,0,child.stderr?.slice(-1000));
        const row=JSON.parse(child.stdout);
        if(!reference)reference=row.product;
        assert.deepEqual(row.product,reference);
        assert.equal(row.stages.length>0,profile);
        samples[j].push({started,elapsed,...row});
      }
      console.error(round+1,...samples.map(rows=>{
        const row=rows.at(-1),m=row.ready;
        return [m.wall,m.thread,m.cpu,row.peakRssKiB/1024].map(Math.round).join('/');
      }));
    }
    out.rounds=samples[0].length;
    assert.ok(out.rounds>0);
    console.log(JSON.stringify({...out,end:new Date()}));
  }finally{rmSync(base,{recursive:true,force:true});}
}
