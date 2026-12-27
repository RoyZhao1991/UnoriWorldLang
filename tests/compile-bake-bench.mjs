// Compare unmodified compilers in two independent trees. Neither benchmark
// imports a graphics device. Before timing, verify the two generated grids
// reproduce the exact WorldLang pages from the six-order engine series.
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {cpus} from 'node:os';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {ROOT} from './util.mjs';
import {archivedDriver} from './bake-driver.mjs';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=p=>readFileSync(join(ROOT,p),'utf8');
const fixture=read('tests/fixtures/bake-grid.wl');
const scenarios=[
  {count:15360,code:fixture.replace('61440','15360').replaceAll('320','160').replace('159.5','79.5').replace('95.5','47.5').replace('50.0','25.0'),page:'1080e'},
  {count:61440,code:fixture,page:'4ke'},
  {count:61440,code:fixture.replace('scale:vec3','rot:yaw(0.0001*f32(i)),scale:vec3'),page:null}
];
async function load(root){
  const get=s=>import(pathToFileURL(join(root,s)));
  const {compile}=await get('src/compile.mjs'),{mem,src}=await get('tests/util.mjs');
  const {webPage}=await get('src/web.mjs');
  return {compile,webPage,mem,src,compiler:digest(readFileSync(join(root,'src/compile.mjs')))};
}
const check=process.argv[2]==='--check';
assert.ok(process.argv[2],'expected a reference tree or --check');
if(!check)assert.ok(global.gc,'use node --expose-gc tests/compile-bake-bench.mjs REFERENCE_TREE');
const tools=check?[await load(ROOT)]:[await load(resolve(process.argv[2])),await load(ROOT)];
if(!check)assert.notEqual(tools[0].compiler,tools[1].compiler,'expected distinct compiler builds');
const archive=check&&JSON.parse(read('evidence/branch/compiler.json'));
if(check){
  const reference=JSON.parse(read('evidence/branch/equivalence.json'));
  assert.equal(archive.trials.length,scenarios.length);
  assert.deepEqual(archive.compilers,[reference.compilerSHA256.before,reference.compilerSHA256.after]);
  assert.equal(archive.compilers[1],archivedDriver(tools[0].compiler));
  assert.equal(reference.layoutSHA256,digest(read('src/bake-layout.mjs')));
}
const trials=[];
for(const {code,count,page} of scenarios){
  const opts=tools.map(t=>({...t.src(code),portable:true}));
  let expected;
  function run(i,measure){
    const t=tools[i];
    if(measure)global.gc();
    const begin=performance.now();
    const c=t.compile(t.mem,opts[i]);
    const wall=performance.now()-begin;
    assert.equal(c.report.staticInstances,count);
    const wasm=digest(c.wasm);
    if(!measure){
      const html=digest(t.webPage(c));
      if(page)assert.equal(html,JSON.parse(read('evidence/chroma/'+page+'.json')).rounds[0].builds.worldGPU);
      const stamp={wasm,html,count,wasmBytes:c.wasm.byteLength,source:digest(code),page};
      if(expected)assert.deepEqual(stamp,expected);
      expected=stamp;
    }
    assert.equal(wasm,expected.wasm);
    return {i,wall,...c.ms};
  }
  const warmup=tools.map((_,i)=>run(i,false));
  if(check){
    const record=archive.trials[trials.length];
    assert.deepEqual(expected,record.expected);
    assert.deepEqual(record.warmup.map(r=>r.i),[0,1]);
    assert.deepEqual(record.runs.map(r=>r.i),Array.from({length:6},()=>[0,1,1,0,1,0,0,1]).flat());
    for(const r of record.runs)for(const k of ['wall','bake','assets','encode']){
      assert.ok(Number.isFinite(r[k])&&r[k]>0);
    }
    assert.deepEqual(summarize(record),record.summary);
    trials.push({expected,summary:record.summary});
    continue;
  }
  const runs=[];
  for(let r=0;r<12;r++){
    for(const i of r%2?[1,0,0,1]:[0,1,1,0])runs.push(run(i,true));
  }
  trials.push({expected,warmup,runs});
  console.error('compiled',count,page??'rotation',runs.length);
}
function stats(arr){
  const a=arr.toSorted((a,b)=>a-b),n=a.length;
  const p=q=>a[Math.ceil(n*q)-1];
  return {n,median:(a[n/2-1]+a[n/2])/2,p95:p(.95),p99:p(.99)};
}
function summarize(t){
  return [0,1].map(i=>{
    const xs=t.runs.filter(x=>x.i===i);
    return Object.fromEntries(['wall','bake','assets','encode'].map(k=>[k,stats(xs.map(x=>x[k]))]));
  });
}
if(!check)for(const t of trials)t.summary=summarize(t);
console.log(JSON.stringify({node:process.version,host:cpus()[0].model,compilers:tools.map(t=>t.compiler),
  scope:'ms to compile portable WL in a warm Node process. GC before each measured call. No browser startup, verification, HTML encoding or frame execution in timings. Same-machine 10.05 soak active.',trials},null,2));
