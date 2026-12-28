import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {toolchain,digest,read,base} from './architecture-build.mjs';
import {openPages} from './scatter-beam.mjs';
import {runBatch,replay,stats} from './beam-cost.mjs';
import {plan} from './mask-cost.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const file='acceptance/07/mirror-branches.wl';
const old=read('compiled').records[file].debug;
const source=readFileSync(join(root,file),'utf8').replace('reflectionBounces:3','reflectionBounces:2')
  .replace('reflectionBranches:2,','').replace('cinema {','cinema {reflectionBranches:1,');
const pair=read('pairs').rows.find(r=>r.name==='glass');
const [action,ref,dir,variant]=process.argv.slice(2);
const mode=(action==='run'?variant:action)??'auto';
assert.ok(['auto','median','inline'].includes(mode));
const control=mode==='inline'?pair.trial:mode==='auto'?pair.fast:pair.general;
assert.equal(control.source,digest(source));
const versions=['previous','current'];
const state='[wl.world.metrics().ticks,wl.hash(),wl.world.metrics().wasmBytes]';
async function build(dir){
  const engine=await toolchain(dir),path=resolve(dir,file);
  const r=engine.build(file,false,{forkMode:mode,readFile:p=>p===path?source:readFileSync(p,'utf8')});
  assert.equal(r.info.source,old.source);
  const meta=r.c.meta;
  assert.equal(meta.cinema.reflectionBranches,1);
  return {page:r.page,info:{...r.info,source:digest(source)},compileMs:r.compileMs};
}
function schedule(h,r){
  const {width,height,warmup}=plan(h,r);
  const [a,b]=r===1?versions:versions.toReversed();
  return {name:'beam',height,width,warmup,round:r,frames:32,order:[a,b,b,a]};
}
function output(h,r){return ({auto:'area-',inline:'single-',median:'order-'})[mode]+h+'-'+r+'.json';}
async function measure(b,h,r){
  const config=schedule(h,r),{width,height,order}=config,runs=[];
  const pages={},info={},compileMs={};
  for(const key of versions)({page:pages[key],info:info[key],compileMs:compileMs[key]}=b[key]);
  await openPages(width,pages,async open=>{
    for(const [i,key] of order.entries()){
      const visit=await open(key,async p=>{
        const groups=[],checks=[];
        for(const n of (r+i)%2?[1,8]:[8,1]){
          groups.push(await p.ev('('+runBatch+')('+JSON.stringify(config)+','+n+')',240000));
          checks.push(await p.ev(state));
        }
        const shots=[];
        for(const k of ['', 'KeyW','Digit2','Space']){
          if(k){await p.key(k,true);await p.key(k,false);}
          const shot=await p.ev('('+replay+')(1,'+width+','+height+')',60000);
          shots.push({...shot,state:await p.ev(state)});
        }
        return {key,groups,checks,shots};
      });
      runs.push(visit);
    }
  });
  return {base,config,info,compileMs,runs};
}
function summarize(visits){
  const report={};
  for(const key of versions){
    const runs=visits.filter(r=>r.key===key),groups=runs.flatMap(v=>v.groups);
    const rows=n=>groups.filter(g=>g.n===n).flatMap(g=>g.rows.map(x=>x[1]));
    const one=rows(1),batch=rows(8);
    report[key]={first:stats(runs.map(r=>r.groups[0].firstFrameMs)),latency:stats(one),over:one.filter(t=>t>1000/60).length,
      bytes:groups[0].bytes,wasm:runs[0].checks[0][2],fps:batch.length*8000/batch.reduce((s,t)=>s+t,0)};
  }
  return {...report,ratio:report.current.fps/report.previous.fps};
}
async function audit(dir){
  const out={},candidate=await build(root);
  assert.equal(control.shader,candidate.info.reflected);
  for(const h of [1080,2160]){
    const reports=[1,2].map(r=>JSON.parse(readFileSync(join(dir,output(h,r)))));
    const first=reports[0].runs[0],images={};
    for(const [i,a] of reports.entries()){
      assert.equal(a.base,base);assert.deepEqual(a.config,schedule(h,i+1));
      assert.deepEqual(a.info,reports[0].info);
      assert.deepEqual(a.info.current,candidate.info);
      for(const k of ['source','raster','vertex'])assert.equal(a.info.current[k],a.info.previous[k]);
      assert.notEqual(a.info.current.reflected,a.info.previous.reflected);
      assert.deepEqual(a.runs.map(v=>v.key),a.config.order);
      for(const [j,v] of a.runs.entries()){
        assert.deepEqual(v.groups.map(g=>g.n),(1+i+j)%2?[1,8]:[8,1]);
        assert.deepEqual(v.checks,first.checks);assert.deepEqual(v.checks.map(s=>s[0]),[40,80]);
        for(const g of v.groups){
          assert.equal(g.triangles,12);assert.equal(g.frames,40);assert.equal(g.rows.length*g.n,32);
          assert.equal(g.adapter.fallback,false);assert.equal(g.bytes,first.groups[0].bytes);
          assert.deepEqual(g.adapter,first.groups[0].adapter);assert.equal(g.browser,first.groups[0].browser);
          assert.ok(g.firstFrameMs>0&&g.bytes>0);
          for(const [submit,total] of g.rows)assert.ok(total>=submit&&submit>=0&&total>0);
        }
        assert.equal(new Set(v.shots.map(s=>s.hdr)).size,4);
        assert.deepEqual(v.shots.map(s=>s.state),first.shots.map(s=>s.state));
        assert.deepEqual(v.shots,images[v.key]??=v.shots);
      }
    }
    const changed={};
    for(const k of ['hdr','rgba'])changed[k]=images.current.filter((s,i)=>s[k]!==images.previous[i][k]).length;
    out[h]={all:summarize(reports.flatMap(a=>a.runs)),ratios:reports.map(a=>summarize(a.runs).ratio),changed};
  }
  return out;
}
if(action==='run'){
  const b={previous:await build(ref),current:await build(root)};
  mkdirSync(dir,{recursive:true});
  for(const r of [1,2])for(const h of [1080,2160]){
    const a=await measure(b,h,r);
    writeFileSync(join(dir,output(h,r)),JSON.stringify(a)+'\n',{flag:'wx'});
    console.error(r,h,summarize(a.runs).ratio);
  }
}
console.log(JSON.stringify(await audit(action==='run'?dir:join(root,'evidence/architecture/timing')),null,2));
