// Every fresh process sees exactly the same absolute compiler path.
// No V8 or operating-system collection requests and no sample trimming.
import {cpSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir,cpus,release} from 'node:os';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {sha,example} from '../harness.mjs';
const diagnostic=process.argv.includes('--stages');
const withMeshes=process.argv.includes('--mesh');
const rounds=Number(process.env.REPEATS??(diagnostic?4:withMeshes?10:12));
const label=process.env.REAL??'skerry';
const program=example(label),input=JSON.stringify(program);
const ids=process.argv.includes('--validate')?['hold','authored','reuse-authored']:['hold','tip-measured','reuse',...withMeshes?['authored','reuse-authored']:[]];
const meshes=ids.map(id=>readFileSync(id+'/src/mesh.mjs','utf8'));
const versions=ids.map(id=>readFileSync(id+'/src/opt.mjs','utf8'));
const root=mkdtempSync(resolve(tmpdir(),'wl-cold-identical-'));
const variant=process.env.VARIANT==='reuse'?2:1;
const plans=diagnostic?[[0,0],[variant,0],[0,variant],[variant,variant]]:ids.map((_,i)=>[i,i]);
const cycles=Array.from({length:5},(_,i)=>[0,1,4,2,3].map(k=>(k+i)%5));
const sequence=diagnostic?[[0,1,3,2],[3,2,0,1],[2,3,1,0],[1,0,2,3]]:withMeshes?[...cycles,...cycles.map(r=>r.slice().reverse())]:[
  [0,1,2],[2,1,0],[1,2,0],[0,2,1],[2,0,1],[1,0,2]
];
const out={utc:new Date(),cpu:cpus()[0].model,os:release(),node:process.version,diagnostic,
  rounds,label,source:sha(program.text),mesh:Object.fromEntries(ids.map((s,i)=>[s,sha(meshes[i])])),variants:Object.fromEntries(ids.map((s,i)=>[s,sha(versions[i])])),
  plans:plans.map(pair=>pair.map(i=>ids[i])),sequence,raw:plans.map(()=>[])};
const median=list=>{const s=list.slice().sort((x,y)=>x-y);return (s[list.length>>1]+s[(list.length-1)>>1])/2;};
try{
  cpSync('hold',root,{recursive:true});
  const worker=resolve(root,'worker.mjs');
  const opt=resolve(root,'src/opt.mjs'),mesh=resolve(root,'src/mesh.mjs');
  let source=readFileSync(new URL('./cold.mjs',import.meta.url),'utf8');
  if(diagnostic){
    // A separate process set diagnoses phase memory. It never contributes
    // latency, throughput or resident-set estimates to the primary runs.
    writeFileSync(resolve(root,'src/replacement.mjs'),versions[variant]);
    const path=resolve(root,'src/compile.mjs');
    const original=readFileSync(path,'utf8');
    const patched="import {optimize as alternate} from './replacement.mjs';\n"+original
      .replace('optimize(ir);',"(process.env.WL_BAKE==='1'?alternate:optimize)(ir);")
      .replace('if (opt) optimize(ir, passes);',"if (opt) (process.env.WL_MAIN==='1'?alternate:optimize)(ir, passes);")
      .replace('ms[k] = +(performance.now() - t).toFixed(1);',
        'ms[k] = +(performance.now() - t).toFixed(1); (globalThis.stageMemory??=[]).push({stage:k,...process.memoryUsage(),peakRssKiB:process.resourceUsage().maxRSS});');
    for(const k of ['process.env.WL_BAKE','process.env.WL_MAIN','globalThis.stageMemory'])assert.ok(patched.includes(k));
    writeFileSync(path,patched);
    source=source.replace('phases:c.ms,','stageMemory:globalThis.stageMemory,phases:c.ms,');
  }
  source=source.replace('peakRssKiB:process.resourceUsage().maxRSS',
    "peakRssKiB:process.resourceUsage().maxRSS,full:createHash('sha256').update(c.wasm).digest('hex'),shader:createHash('sha256').update(c.wgsl).digest('hex')");
  assert.ok(source.includes('full:createHash'));
  writeFileSync(worker,source);
  let reference;
  for(let step=0;step<rounds;step++){
    for(const index of sequence[step%sequence.length]){
      const [bake,main]=plans[index];
      if(!diagnostic){
        writeFileSync(opt,versions[bake]);
        writeFileSync(mesh,meshes[bake]);
      }
      const env={...process.env,WL_BAKE:bake?'1':'0',WL_MAIN:main?'1':'0'};
      const child=spawnSync(process.execPath,[worker,'--worker',root],{input,env,encoding:'utf8'});
      assert.equal(child.status,0,child.stderr);
      const entry=JSON.parse(child.stdout);
      if(!reference)reference=entry;
      for(const key of ['stateSha','memory','bytes','full','shader'])assert.equal(entry[key],reference[key],key);
      if(diagnostic)assert.ok(entry.stageMemory.some(x=>x.stage==='optimize'));
      out.raw[index].push(entry);
    }
    console.error(step+1,...out.raw.map(rows=>rows.at(-1).peakRssKiB));
  }
  const keys=['compile','ready','peakRssKiB'];
  out.summary=out.raw.map(rows=>Object.fromEntries(keys.map(k=>[k,median(rows.map(x=>x[k]))])));
  console.error(out.summary);
  for(const rows of out.raw)console.error('assets,bake,optimize',...['assets','bake','optimize'].map(k=>median(rows.map(x=>x.phases[k]))));
  if(diagnostic){
    out.stages=out.raw.map(rows=>rows[0].stageMemory.map(({stage},i)=>{
      const p=rows.map(x=>x.stageMemory[i]);
      const result=Object.fromEntries(['heapTotal','heapUsed','arrayBuffers','rss'].map(k=>[k,median(p.map(x=>x[k]))]));
      return {stage,...result,peakRssKiB:median(p.map(x=>x.peakRssKiB))};
    }));
    for(const rows of out.stages)console.error(rows.map(x=>x.stage+':'+x.peakRssKiB).join(' '));
  }
  out.end=new Date();
  console.log(JSON.stringify(out));
}finally{rmSync(root,{recursive:true,force:true});}
