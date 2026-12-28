// Two compilers, identical WL programs. Refuse to time mismatched pages.
// A timing difference between bit-identical outputs quantifies variability,
// not an execution speed change caused by a compile-time refactoring.
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {base,read,toolchain,digest} from './architecture-build.mjs';
import {names,file} from './architecture-replay.mjs';
import {openPages} from './scatter-beam.mjs';
import {stats,replay,runBatch} from './beam-cost.mjs';

const corpus=read('compiled').records;
const dir0=fileURLToPath(new URL('../evidence/architecture/timing',import.meta.url));
const variants=['previous','current'],heights=[1080,2160];
const rounds=[1,2],path=(dir,name,h,r)=>join(dir,name+'-'+h+'-'+r+'.json');
export function schedule(name,height,round){
  assert.ok(names.includes(name)&&heights.includes(height)&&rounds.includes(round));
  const [a,b]=round===1?variants:variants.toReversed();
  return {name,width:height*16/9,height,round,order:[a,b,b,a],frames:16,warmup:8};
}
function status(){
  const m=wl.world.metrics(),s=wl.world.cinema.stats;
  return {ticks:m.ticks,hash:wl.hash(),frames:s.frames,triangles:s.rayTriangles,
    bytes:m.bytes,wasm:m.wasmBytes,host:m.geometryHostBytes,cache:s.rayCacheBytes,
    geometry:s.rayBuilds,partitions:s.rayPartitions,refits:s.rayRefits,
    points:s.rayCloudPrimitives,dispatches:wl.world.compute?.stats.dispatches};
}
export async function measure(engines,name,height,round){
  const config=schedule(name,height,round),{order}=config;
  const pages={},compileMs={},info={};
  for(const key of new Set(order)){
    const built=engines[key].build(file(name));
    assert.ok(!built.c.meta.universe.adaptive);
    assert.deepEqual(built.info,corpus[file(name)].debug);
    pages[key]=built.page;info[key]=built.info;compileMs[key]=built.compileMs;
  }
  assert.ok(pages.previous===pages.current,'unexpected page drift');
  return {base,config,info,compileMs,...await samplePages(config,pages)};
}
export async function samplePages(config,pages){
  const {width,height,order,round}=config,runs=[];
  const utc=new Date().toISOString();
  await openPages(width,pages,async open=>{
    for(const [i,key] of order.entries()){
      const visit=await open(key,async p=>{
        const groups=[],shots=[];
        for(const n of (i+round)%2?[1,8]:[8,1]){
          const before=await p.ev('('+status+')()');
          const g=await p.ev('('+runBatch+')('+JSON.stringify(config)+','+n+')',240000);
          const after=await p.ev('('+status+')()');
          groups.push({...g,before,after});
          shots.push(await p.ev('('+replay+')(0,'+width+','+height+')',90000));
        }
        return {key,groups,shots};
      });
      runs.push(visit);
    }
  });
  return {utc,runs};
}

export function aggregate(runs){
  const metrics={};
  for(const key of variants){
    const visits=runs.filter(v=>v.key===key);
    const rows=n=>visits.flatMap(v=>v.groups.find(g=>g.n===n).rows);
    const single=rows(1).map(r=>r[1]),batches=rows(8).map(r=>r[1]);
    metrics[key]={start:stats(visits.map(v=>v.groups[0].firstFrameMs)),latency:stats(single),
      submit:stats(rows(1).map(r=>r[0])),over:single.filter(t=>t>1000/60).length,
      batches:stats(batches.map(t=>t/8)),fps:8000*batches.length/batches.reduce((a,b)=>a+b,0)};
  }
  return {...metrics,ratio:metrics.current.fps/metrics.previous.fps};
}
function validate(report,first){
  const {config:{name,height,round},runs}=report,info=corpus[file(name)].debug;
  assert.equal(report.base,base);
  assert.deepEqual(report.config,schedule(name,height,round));
  assert.deepEqual(runs.map(v=>v.key),report.config.order);
  for(const k of variants){
    assert.deepEqual(report.info[k],info);assert.ok(report.compileMs[k]>0);
  }
  verifySamples(report,first,()=>first.shots);
}
export function verifySamples({config:{round},runs},first,expected){
  for(const [i,v] of runs.entries()){
    assert.deepEqual(v.shots,expected(v.key));
    assert.deepEqual(v.groups.map(g=>g.n),(i+round)%2?[1,8]:[8,1]);
    for(const k of ['rgba','hdr']){
      assert.notEqual(v.shots[0][k],v.shots[1][k]);
      for(const s of v.shots)assert.match(s[k],/^[a-f0-9]{64}$/);
    }
    for(const [j,g] of v.groups.entries()){
      assert.equal(g.frames,24);
      assert.equal(g.n*g.rows.length,16);
      assert.deepEqual(g.adapter,first.groups[0].adapter);
      assert.equal(g.adapter.fallback,false);
      assert.equal(g.browser,first.groups[0].browser);
      assert.ok(g.firstFrameMs>0&&g.bytes>0&&g.triangles>0&&g.before.wasm>0);
      assert.equal(g.bytes,Object.values(g.after.bytes).reduce((a,b)=>a+b,0));
      assert.equal(g.triangles,g.after.triangles);
      for(const [submit,total] of g.rows)assert.ok(submit>=0&&total>=submit&&total>0);
      assert.deepEqual([g.before.ticks,g.after.ticks],[j*24,j*24+24]);
      assert.equal(g.after.frames-g.before.frames,24);
      assert.notEqual(g.before.hash,g.after.hash);
      assert.deepEqual(g.before,first.groups[j].before);
      assert.deepEqual(g.after,first.groups[j].after);
    }
  }
}

export function audit(dir=dir0){
  const results=[],unique=new Set();
  for(const name of names)for(const h of heights){
    const reports=rounds.map(r=>JSON.parse(readFileSync(path(dir,name,h,r))));
    const first=reports[0].runs[0];
    for(const [i,a] of reports.entries()){
      assert.deepEqual(a.config,schedule(name,h,rounds[i]));
      validate(a,first);
      for(const visit of a.runs){
        const hash=digest(JSON.stringify(visit.groups.map(g=>g.rows)));
        assert.ok(!unique.has(hash));unique.add(hash);
      }
    }
    const g=first.groups[0];
    results.push({name,height:h,triangles:g.triangles,gpu:g.bytes,wasm:g.after.wasm,cache:g.after.cache,
      adapter:g.adapter,browser:g.browser,compileMs:reports.map(r=>r.compileMs),
      ratios:reports.map(r=>aggregate(r.runs).ratio),...aggregate(reports.flatMap(r=>r.runs))});
  }
  assert.equal(unique.size,80);
  return results;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [action,source,out,only,h,r]=process.argv.slice(2);
  if(action==='run'){
    const engines={previous:await toolchain(resolve(source)),current:await toolchain()};
    mkdirSync(out,{recursive:true});
    for(const round of rounds)for(const name of names)for(const height of heights){
      if(only&&name!==only||h&&+h!==height||r&&+r!==round)continue;
      const a=await measure(engines,name,height,round);
      writeFileSync(path(out,name,height,round),JSON.stringify(a)+'\n',{flag:'wx'});
      validate(a,a.runs[0]);
      console.error(new Date().toISOString(),name,height,round,aggregate(a.runs).ratio);
    }
    if(only||h||r)process.exit(0);
  }
  console.log(JSON.stringify(audit(action==='run'?out:source),null,2));
}
