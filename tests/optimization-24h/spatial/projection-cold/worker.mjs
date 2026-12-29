// Executed once per sample. The parent installs the selected compiler BEFORE
// process launch. All workers see the same argv, cwd, entry path and stdin.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as Module from 'node:module';
import {cachedDataVersionTag} from 'node:v8';
assert.deepEqual(process.execArgv,[]);
for(const name of ['NODE_OPTIONS','NODE_COMPILE_CACHE','NODE_DISABLE_COMPILE_CACHE','NODE_V8_COVERAGE'])
 assert.equal(process.env[name],undefined);
assert.equal(Module.getCompileCacheDir?.(),undefined);
const bytes=readFileSync(0),spec=JSON.parse(bytes);
const root=resolve('active'),file=resolve(root,spec.entry),dep=resolve(root,'mem/plate.wl');
const start=process.resourceUsage();
const wall=()=>performance.now();
const cpu=()=>{const t=process.threadCpuUsage();return (t.user+t.system)/1000;};
const t0=wall(),c0=cpu();
const {compile,defaultRead}=await import(pathToFileURL(resolve(root,'src/compile.mjs')));
const t1=wall(),c1=cpu();
const c=compile(file,{readFile:p=>p===file?spec.text:spec.law&&p===dep?spec.law:defaultRead(p)});
const t2=wall(),c2=cpu();
const mod=new WebAssembly.Module(c.wasm);
const t3=wall(),c3=cpu();
const {exports:X}=new WebAssembly.Instance(mod);
X.init();
const t4=wall(),c4=cpu();
X.tick();
const t5=wall(),c5=cpu();
const end=process.resourceUsage();
const mem=Buffer.from(X.memory.buffer),state=mem.subarray(...c.meta.stateRange);
assert.equal(mem.readInt32LE(c.meta.state['main.status'].addr),0);
assert.deepEqual(c.diags.json(),[]);
const sha=v=>createHash('sha256').update(v).digest('hex');
function sections(wasm){
 const chunks=[wasm.subarray(0,8)];
 for(let i=8;i<wasm.length;){
  const from=i,code=wasm[i++];
  let len=0,shift=0;
  for(;;){
   const b=wasm[i++];len+=(b&127)<<shift;shift+=7;
   if(b<128)break;
  }
  i+=len;assert.ok(i<=wasm.length);
  if(code)chunks.push(wasm.subarray(from,i));
 }
 return Buffer.concat(chunks);
}
function times(a,b,c,d,e,f){
 return {import:b-a,compile:c-b,wasm:d-c,init:e-d,tick:f-e,ready:f-a};
}
const standard=sections(c.wasm),relations=c.report.relationCache??[];
console.log(JSON.stringify({
 version:process.version,cacheDir:Module.getCompileCacheDir?.()??null,flags:cachedDataVersionTag(),
 sha:{stdin:sha(bytes),wasm:sha(c.wasm),standard:sha(standard),wgsl:sha(c.wgsl),state:sha(state)},
 size:{wasm:c.wasm.length,standard:standard.length,wgsl:Buffer.byteLength(c.wgsl),state:state.length,
   pages:mem.length/65536,relationWords:relations.reduce((s,r)=>s+r.words,0)},
 structure:{calls:relations.length,projections:relations.filter(r=>r.projection).map(r=>[r.index,r.projection.from,r.projection.arg])},
 wall:times(t0,t1,t2,t3,t4,t5),thread:times(c0,c1,c2,c3,c4,c5),compiler:c.ms,ir:c.report.ir,
 resource:{peakRssKiB:end.maxRSS,minFaults:end.minorPageFault-start.minorPageFault,
   majFaults:end.majorPageFault-start.majorPageFault,voluntary:end.voluntaryContextSwitches-start.voluntaryContextSwitches,
   involuntary:end.involuntaryContextSwitches-start.involuntaryContextSwitches}
}));
