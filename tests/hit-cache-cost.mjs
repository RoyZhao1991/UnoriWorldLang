// Hardware comparison for Tides. Compile the original WL and a copy
// with exactly one additional cinema option. No shader substitution.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {cloudTree} from '../runtime/ray-cloud.js';
import {ROOT,overlay} from './util.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {stats,replay} from './beam-cost.mjs';
import {schedule as original} from './cloud-tree-cost.mjs';

const file='examples/orbits/main.wl';
const read=path=>JSON.parse(readFileSync(join(ROOT,'evidence',path)));
const reference=(height,round)=>read('cloud-tree/orbits-'+height+'-'+round+'.json');
const variants=['tree','cached'];

export function schedule(height,round){
  const [a,b]=round===1?variants:variants.toReversed();
  return {...original('orbits',height,round),order:[a,b,b,a]};
}

export function build(round=1){
  const path=join(ROOT,file),source=readFileSync(path,'utf8');
  assert.equal(source.split('rayCloud:true').length,2);
  assert.doesNotMatch(source,/rayHitCache/);
  const cached=source.replace('rayCloud:true','rayCloud:true,rayHitCache:true');
  const pages={},versions={},compileMs={};
  const info={file,source:digest(source),cached:digest(cached),versions};
  for(const key of round===1?variants:variants.toReversed()){
    const enabled=key==='cached';
    const readFile=enabled?overlay({[path]:cached}):undefined;
    const start=performance.now();
    const c=compile(path,{portable:true,verify:validate,readFile});
    compileMs[key]=performance.now()-start;
    const {cinema,cloud,rayShader}=c.meta;
    assert.ok(c.proof.ok&&cinema.rayCloud&&cloud.additive);
    assert.equal(!!cinema.rayHitCache,enabled);
    const shape=cloudTree(cloud);
    assert.deepEqual([shape.count,shape.faces,shape.segments],[4096,0,0]);
    pages[key]=webPage(c);
    versions[key]={shape,page:digest(pages[key]),wasm:digest(c.wasm),bytes:c.wasm.length,shader:digest(rayShader)};
  }
  assert.deepEqual(versions.cached.shape,versions.tree.shape);
  assert.equal(versions.tree.shader,versions.cached.shader);
  for(const k of ['page','wasm'])assert.notEqual(versions.tree[k],versions.cached[k]);
  return {pages,info,compileMs};
}

// Same timed region and state checks as cloud-tree-cost. Take both
// readbacks after all measurements in this visit, never in a timed loop.
async function batch({width,height,warmup,frames},n){
  const q=wl.renderer.device.queue,rows=[],cinema=wl.world.cinema.stats;
  const state=()=>({epoch:cinema.rayHitCacheEpoch??0,builds:cinema.rayBuilds,draws:cinema.frames,refits:cinema.rayCloudBuilds,dispatches:wl.world.compute.stats.dispatches,
    ticks:wl.world.metrics().ticks,time:wl.state('main.frame'),active:wl.state('main.active'),
    held:wl.state('main.held'),planet:wl.state('main.planet'),direct:wl.state('main.direct')});
  await q.onSubmittedWorkDone();
  const before=state();
  for(let i=-warmup;i<frames;i+=n){
    const t=performance.now();
    for(let j=0;j<n;j++){
      const pending=wl.step(1);
      if(pending)await pending;
      wl.renderer.redraw();
      if(!wl.frame(0))throw Error('missing draw');
    }
    const sent=performance.now();
    await q.onSubmittedWorkDone();
    if(i>=0)rows.push([sent-t,performance.now()-t]);
  }
  const after=state(),canvas=document.querySelector('canvas'),m=wl.world.metrics();
  if(canvas.width!==width||canvas.height!==height||wl.renderScale!==1||m.paused||
     wl.lost||wl.trap||wl.renderer.errors.length)throw Error('invalid frame sequence');
  return {n,rows,before,after,firstFrameMs:wl.firstFrameMs,browser:navigator.userAgent,adapter:m.adapter,
    gpu:m.gpuKnownBytes,wasm:m.wasmBytes,geometryHost:m.geometryHostBytes,bytes:m.bytes,
    cloud:m.cloud.count,density:m.cloud.density,drawn:m.cloud.drawn,primitives:cinema.rayCloudPrimitives,
    treeBytes:cinema.rayCloudBytes,cacheBytes:cinema.rayHitCacheBytes??0,reason:cinema.rayHitCacheReason??null,
    triangles:cinema.rayTriangles,downloaded:m.compute.downloaded};
}

const groupsFor=(round,i)=>(i+round)%2?[1,8]:[8,1];
export async function measure(config){
  const {height,width,round,order}=config,{pages,info,compileMs}=build(round),runs=[];
  await openPages(width,pages,async open=>{
    for(const [i,key] of order.entries()){
      const visit=await open(key,async p=>{
        const groups=[],shots=[];
        for(const n of groupsFor(round,i)){
          const group=await p.ev('('+batch+')('+JSON.stringify(config)+','+n+')',180000);
          groups.push(group);
          console.error(height,round,key,n,JSON.stringify(stats(group.rows.map(v=>v[1]/n))));
        }
        for(const ticks of [1,11,23])shots.push(await p.ev('('+replay+')('+ticks+','+width+','+height+')',60000));
        return {key,groups,shots};
      });
      runs.push(visit);
    }
  });
  return {config,info,compileMs,runs};
}

export function summarize(reports){
  assert.ok([1,2].includes(reports.length));
  if(reports.length===2)assert.deepEqual(reports.map(r=>r.config.round),[1,2]);
  const {config:{height},info}=reports[0],result={};
  assert.deepEqual(info,build().info);
  const baseline=reference(height,1),first=baseline.runs[0],m=first.groups[0];
  assert.equal(info.source,baseline.info.source);
  assert.deepEqual(info.versions.tree,{shape:baseline.info.shape,...baseline.info.versions.tree});
  assert.equal(first.shots.length,3);
  for(const k of ['hdr','rgba']){
    for(const s of first.shots)assert.match(s[k],/^[a-f0-9]{64}$/);
    assert.equal(new Set(first.shots.map(s=>s[k])).size,3);
  }
  for(const {config:c,info:metadata,compileMs,runs} of reports){
    assert.deepEqual(c,schedule(height,c.round));
    assert.deepEqual(metadata,info);
    assert.deepEqual(runs.map(r=>r.key),c.order);
    for(const key of variants)assert.ok(Number.isFinite(compileMs[key])&&compileMs[key]>0);
    for(const [i,{key,groups,shots}] of runs.entries()){
      assert.deepEqual(shots,first.shots);
      assert.deepEqual(groups.map(g=>g.n),groupsFor(c.round,i));
      assert.deepEqual(groups[0].after,groups[1].before);
      assert.equal(groups[0].before.ticks,0);
      assert.equal(groups[0].firstFrameMs,groups[1].firstFrameMs);
      for(const g of groups){
        for(const k of ['browser','adapter','wasm','geometryHost'])assert.deepEqual(g[k],m[k]);
        assert.ok(g.adapter.fallback===false&&g.firstFrameMs>0);
        const {bytes,count}=info.versions[key].shape;
        assert.deepEqual([g.cloud,g.density,g.drawn,g.primitives,g.treeBytes,g.triangles,g.downloaded],
          [count,1,count,count,bytes,3972,0]);
        // Cache keys and values each occupy one vec4 per pixel. The
        // optional epoch adds one vec4 to the parameters uniform.
        const enabled=key==='cached',storage=enabled?32*c.width*c.height:0;
        const extra=enabled?storage+16:0;
        assert.deepEqual([g.cacheBytes,g.reason],[storage,null]);
        assert.deepEqual(g.bytes,{...m.bytes,cinema:m.bytes.cinema+extra});
        assert.equal(g.gpu,m.gpu+extra);
        assert.equal(g.after.builds,g.before.builds);
        assert.equal(g.after.epoch,g.before.epoch);
        assert.ok(enabled?g.after.epoch>0:g.after.epoch===0);
        assert.equal(g.treeBytes,m.treeBytes);
        assert.equal(g.gpu,Object.values(g.bytes).reduce((s,n)=>s+n,0));
        for(const k of ['draws','refits','ticks','dispatches']){
          assert.equal(g.after[k]-g.before[k],(k==='dispatches'?3:1)*(c.warmup+c.frames));
        }
        for(const s of [g.before,g.after]){
          assert.deepEqual([s.active,s.held,s.planet,s.direct,s.time],[1,0,1,0,s.ticks]);
        }
        assert.equal(g.rows.length*g.n,c.frames);
        for(const row of g.rows)assert.ok(row.length===2&&row.every(Number.isFinite)&&row[0]>=0&&row[1]>=row[0]&&row[1]>0);
      }
    }
  }
  for(const key of variants){
    const visits=reports.flatMap(report=>report.runs.filter(r=>r.key===key));
    const samples=n=>visits.flatMap(r=>r.groups.find(g=>g.n===n).rows);
    const latency=samples(1),batch=samples(8),g=visits[0].groups[0];
    assert.equal(latency.length,64*reports.length);
    assert.equal(batch.length,8*reports.length);
    result[key]={compileMs:reports.map(r=>r.compileMs[key]),gpu:g.gpu,treeBytes:g.treeBytes,cacheBytes:g.cacheBytes,
      first:stats(visits.map(r=>r.groups[0].firstFrameMs)),submit:stats(latency.map(r=>r[0])),
      single:stats(latency.map(r=>r[1])),overBudget:latency.filter(r=>r[1]>1000/60).length,
      batch:stats(batch.map(r=>r[1]/8)),fps:8000*batch.length/batch.reduce((s,a)=>s+a[1],0)};
  }
  return {wasm:m.wasm,geometryHost:m.geometryHost,count:m.primitives,triangles:m.triangles,result,
    speedup:{latency:result.tree.single.median/result.cached.single.median,throughput:result.cached.fps/result.tree.fps}};
}

export function audit(){
  const results={};
  for(const height of [1080,2160]){
    const id='orbits-'+height;
    const reports=[1,2].map(round=>read('hit-cache/'+id+'-'+round+'.json'));
    assert.equal(reports[0].config.height,height);
    results[id]=summarize(reports);
  }
  return results;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [height,round]=process.argv.slice(2);
  if(!height)console.log(JSON.stringify(audit(),null,2));
  else{
    const report=await measure(schedule(+height,+round));
    summarize([report]);
    console.log(JSON.stringify(report,null,2));
  }
}
