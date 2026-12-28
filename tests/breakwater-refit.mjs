// node tests/breakwater-refit.mjs run DIR      writes four raw captures
// node tests/breakwater-refit.mjs summary DIR  audits them without a browser
// node tests/breakwater-refit.mjs 1080 1       prints one raw capture
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from './archive-optics.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {runBatch,replay,stats} from './beam-cost.mjs';

const file='examples/breakwater/main.wl',heights=[1080,2160],rounds=[1,2];
const trace=(dir,height,round)=>join(dir,'breakwater-'+height+'-'+round+'.json');
const json=path=>JSON.parse(readFileSync(path));
const versions=['partition','refit'];
export function build(){
  const path=join(ROOT,file),start=performance.now();
  const c=compile(path,{portable:true,verify:validate}),compileMs=performance.now()-start;
  assert.ok(c.proof.ok&&c.meta.rayDeep&&c.meta.rayDeform?.displaced.length);
  assert.equal(c.meta.universe.adaptive,false);
  const pages={partition:webPage(c,undefined,{deformRefit:false}),refit:webPage(c)};
  const builds=Object.fromEntries(versions.map(v=>[v,{page:digest(pages[v]),htmlBytes:Buffer.byteLength(pages[v])}]));
  assert.notEqual(builds.partition.page,builds.refit.page);
  return {pages,compileMs,info:{file,source:digest(readFileSync(path)),wasm:digest(c.wasm),wasmBytes:c.wasm.length,builds}};
}
export function schedule(height,round){
  assert.ok(heights.includes(height)&&rounds.includes(round));
  const [a,b]=round===1?versions:versions.toReversed();
  const plan=[a,b,b,a].map((version,i)=>({version,batches:(i+round)%2?[1,8]:[8,1]}));
  return {name:'breakwater',width:height*16/9,height,round,plan,warmup:8,frames:16};
}

// Capture outside the timed queue interval. Counters include both warmup
// and measured draws. Replay reads the current pose without another tick.
function state(){
  const c=wl.world.cinema.stats,m=wl.world.metrics();
  return {tick:wl.state('main.frame'),state:wl.hash(),draws:c.frames,builds:c.rayBuilds,
    partitions:c.rayPartitions,reuses:c.rayReuses,refits:c.rayRefits,vertices:c.rayVertexPasses,
    cache:c.rayCacheBytes,gpu:m.gpuKnownBytes,bytes:m.bytes,wasm:m.wasmBytes,
    geometryHost:m.geometryHostBytes,jsHeap:m.jsHeapBytes};
}
export async function measure(height,round){
  const config=schedule(height,round),{width,plan}=config;
  const {pages,info,compileMs}=build(),runs=[],startedUTC=new Date().toISOString();
  await openPages(width,pages,async open=>{
    for(const {version,batches} of plan){
      const visit=await open(version,async p=>{
        const groups=[],shots=[];
        const sample=()=>p.ev('('+state+')()');
        for(const n of batches){
          const before=await sample();
          const g=await p.ev('('+runBatch+')('+JSON.stringify(config)+','+n+')',180000);
          const after=await sample();
          groups.push({...g,before,after});
          shots.push(await p.ev('('+replay+')(0,'+width+','+height+')',60000));
        }
        return {version,groups,shots,end:await sample()};
      });
      runs.push(visit);
      console.error(height,round,version,visit.end.tick,visit.end.reuses,
        stats(visit.groups.find(g=>g.n===1).rows.map(row=>row[1])).median);
    }
  });
  return {config,info,compileMs,startedUTC,runs};
}
const sum=a=>a.reduce((s,v)=>s+v,0);
const budget=1000/60;
function metrics(visits){
  const rows=n=>visits.flatMap(v=>v.groups.find(g=>g.n===n).rows);
  const single=rows(1),batch=rows(8),one=single.map(row=>row[1]),many=batch.map(row=>row[1]);
  const first=visits[0].end;
  const resources={gpuKnownBytes:first.gpu,gpu:first.bytes,wasmMemoryBytes:first.wasm,
    geometryHostBytes:first.geometryHost,rayCacheBytes:first.cache,
    jsHeapEndBytes:visits.map(v=>v.end.jsHeap)};
  const visitsMs=visits.map(v=>v.groups[0].firstFrameMs);
  return {firstFrameMs:stats(visitsMs),submitMs:stats(single.map(row=>row[0])),
    latencyMs:stats(one),budgetMs:budget,overBudget:one.filter(t=>t>budget).length,
    batchSubmitMs:stats(batch.map(row=>row[0])),batchCompletedMs:stats(many),
    batchMsPerFrame:stats(many.map(t=>t/8)),fps:8000*many.length/sum(many),resources,
    counts:visits.map(v=>{
      const {tick,builds,partitions,reuses,refits,vertices}=v.end;
      return {tick,builds,partitions,reuses,refits,vertices};
    })};
}
function summary(visits){
  const [partition,refit]=versions.map(v=>metrics(visits.filter(r=>r.version===v)));
  const speedup={fps:refit.fps/partition.fps};
  for(const k of ['firstFrameMs','submitMs','latencyMs','batchMsPerFrame']){
    speedup[k]=Object.fromEntries(['median','p95','p99'].map(p=>[p,refit[k][p]>0?partition[k][p]/refit[k][p]:null]));
  }
  return {partition,refit,speedup};
}

export function summarize(reports){
  const {config:{height,width},info,runs:[first]}=reports[0],base=first.groups[0];
  assert.deepEqual(reports.map(d=>d.config.round),rounds);
  // Validate the actual pre-refit HTML, independent of later runtime edits.
  const prior=json(join(ROOT,'evidence/deep/breakwater-'+height+'.json'));
  assert.deepEqual(prior.info,{source:info.source,page:info.builds.partition.page});
  assert.equal(info.file,file);
  assert.notEqual(info.builds.refit.page,info.builds.partition.page);
  for(const h of [info.wasm,info.builds.refit.page])assert.match(h,/^[a-f0-9]{64}$/);
  for(const k of ['hdr','rgba']){
    assert.equal(first.shots.length,2);
    assert.notEqual(first.shots[0][k],first.shots[1][k]);
    for(const s of first.shots)assert.match(s[k],/^[a-f0-9]{64}$/);
  }
  const caches={},traces=new Set();
  for(const {runs,config,compileMs,info:variant} of reports){
    assert.deepEqual(variant,info);
    assert.ok(compileMs>0&&Number.isFinite(compileMs));
    assert.deepEqual(config,schedule(height,config.round));
    assert.deepEqual(runs.map(r=>({version:r.version,batches:r.groups.map(g=>g.n)})),config.plan);
    for(const {version,groups,shots,end} of runs){
      assert.deepEqual(shots,first.shots,version+' HDR and display hashes at ticks 24 and 48');
      assert.equal(end.tick,48);
      assert.equal(end.state,first.end.state);
      assert.equal(groups[0].firstFrameMs,groups[1].firstFrameMs);
      const old=version==='partition';
      for(const [i,g] of groups.entries()){
        assert.deepEqual([g.adapter,g.browser],[base.adapter,base.browser]);
        assert.ok(!g.adapter.fallback&&g.firstFrameMs>0&&g.bytes>0);
        assert.doesNotMatch(JSON.stringify(g.adapter),/swiftshader|llvmpipe/i);
        assert.deepEqual([g.frames,g.n*g.rows.length,g.triangles],[24,16,12906]);
        for(const row of g.rows)assert.ok(row.length===2&&row.every(Number.isFinite)&&row[0]>=0&&row[1]>=row[0]&&row[1]>0);
        const hash=digest(JSON.stringify(g.rows));
        assert.ok(!traces.has(hash),'duplicate timing trace');traces.add(hash);
        const {before,after}=g;
        assert.deepEqual([before.tick,after.tick],[24*i,24*(i+1)]);
        assert.equal(after.state,first.groups[i].after.state);
        for(const key of ['draws','builds','refits','vertices'])assert.equal(after[key]-before[key],24,key);
        assert.equal(after.builds,after.reuses+after.partitions);
        assert.equal(after.gpu,g.bytes);
        assert.equal(after.gpu,sum(Object.values(after.bytes)));
        for(const k of ['bytes','gpu','wasm','geometryHost'])assert.deepEqual(after[k],first.end[k]);
        assert.ok(old?after.reuses===0&&after.cache===0:after.reuses>before.reuses&&after.cache>0);
        assert.equal(after.cache,caches[version]??=after.cache);
      }
      assert.deepEqual(groups[1].before.state,groups[0].after.state);
      assert.equal(end.state,groups[1].after.state);
      for(const k of ['builds','partitions','reuses','refits','vertices','cache','gpu','wasm','geometryHost']){
        assert.equal(end[k],groups[1].after[k],k);
      }
    }
  }
  return {height,width,adapter:base.adapter,browser:base.browser,info,
    compileAndVerifyMs:reports.map(r=>r.compileMs),shots:first.shots,
    rounds:reports.map(r=>summary(r.runs)),...summary(reports.flatMap(r=>r.runs))};
}

function checkMotion(info){
  const {file,digest:checksum,rows}=json(join(ROOT,'evidence/deep/refit/motion.json'));
  assert.equal(file,'tests/deform-refit.browser.test.mjs');
  assert.equal(checksum,digest(readFileSync(join(ROOT,file))));
  assert.equal(rows.length,11);
  const work=rows[0],charts=rows.at(-1);
  assert.deepEqual([work.source,work.wasm,work.pages.previous,work.pages.current],
    [info.source,info.wasm,info.builds.partition.page,info.builds.refit.page]);
  for(const [record,name,n,rebuilds] of [[work,'breakwater',32,5],[charts,'charts',9,3]]){
    assert.equal(record.name,name);
    assert.equal(record.frames.length,n);
    assert.equal(record.adapter.fallback,false);
    assert.equal(record.current.rayPartitions,rebuilds);
    assert.equal(record.previous.rayReuses,0);
    assert.equal(record.current.rayBuilds,record.previous.rayBuilds);
    assert.equal(record.current.rayRefits,record.previous.rayRefits);
    for(const [i,f] of record.frames.entries()){
      for(const k of ['rgba','hdr']){
        assert.match(f[k],/^[a-f0-9]{64}$/);
        if(i===n-1)assert.equal(f[k],record.frames[0][k]);
      }
      assert.equal(f.current.rayPartitions+f.current.rayReuses,f.rayBuilds);
      assert.equal(f.previous.rayPartitions,f.rayBuilds);
      assert.ok(f.current.rayCacheBytes>0&&f.previous.rayCacheBytes===0);
      const pattern=name==='breakwater'?'light':'swap';
      if(i>0)assert.equal(f.current.rayPartitions-record.frames[i-1].current.rayPartitions,
        Number(f[pattern]!==record.frames[i-1][pattern]));
      if(name==='breakwater'){
        assert.equal(f.birds.length,6);
        assert.equal(f.rayTriangles,f.light?12906:12904);
        assert.equal(f.strikes,i===4?1:i===5||i===6?2:0);
      }else{
        const r=rows[1+i];
        assert.equal(f.rayTriangles,130);
        for(const key of ['rgba','hdr','swap','translation','shade','shift'])assert.equal(f[key],r[key]);
        assert.ok(r.i===i&&r.n===172800&&r.hdrMax<=.0005&&r.codes<=1&&r.max<.012);
      }
    }
  }
}

export function audit(dir){
  const results=heights.map(h=>summarize(rounds.map(r=>json(trace(dir,h,r)))));
  for(const k of ['adapter','browser','info'])assert.deepEqual(results[0][k],results[1][k]);
  assert.deepEqual(results[0].info,build().info);
  checkMotion(results[0].info);
  return results;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [action,dir]=process.argv.slice(2);
  if(action==='run'||action==='summary'){
    assert.ok(dir,'Specify a capture directory');
    if(action==='run'){
      mkdirSync(dir,{recursive:true});
      for(const r of rounds)for(const h of heights){
        const data=await measure(h,r);
        writeFileSync(trace(dir,h,r),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
      }
    }
    console.log(JSON.stringify(audit(dir),null,2));
  }else{
    console.log(JSON.stringify(await measure(+action,+dir),null,2));
  }
}
