import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {toolchain,read,digest} from './architecture-build.mjs';
import {schedule,samplePages,verifySamples,aggregate} from './architecture-cost.mjs';
import {ROOT} from './util.mjs';
import {file} from './architecture-replay.mjs';
const base='dfa7eae3c708a602c52aae63c8fe66d53c670fc9';
const names=['breakwater','veil'],resolutions=[1080,2160];
const [action,ref,dir]=process.argv.slice(2);
const path=(name,h,r)=>join(dir??join(ROOT,'evidence/grazing'),name+'-'+h+'-'+r+'.json');
const historical=read('compiled').records;
const now=await toolchain(ROOT,{historical:false}),old=await toolchain(ref,{historical:!ref});
function pair(name){
  const previous=old.build(file(name)),current=now.build(file(name));
  assert.ok(!current.c.meta.universe.adaptive);
  assert.deepEqual(previous.info,historical[file(name)].debug);
  assert.deepEqual(previous.c.meta.cinema,current.c.meta.cinema);
  assert.deepEqual(previous.info.vertex,current.info.vertex);
  assert.deepEqual(previous.info.source,current.info.source);
  assert.notEqual(previous.info.raster,current.info.raster);
  assert.equal(previous.info.reflected!==current.info.reflected,!!current.c.meta.rayDeep);
  const pages={},info={},compileMs={};
  for(const [id,b] of Object.entries({previous,current})){
    pages[id]=b.page;info[id]=b.info;compileMs[id]=b.compileMs;
  }
  return {pages,info,compileMs};
}
const pairs=Object.fromEntries(names.map(n=>[n,pair(n)]));
if(action==='run'||action==='repeat'){
  mkdirSync(dir,{recursive:true});
  for(const r of [1,2])for(const n of names)for(const h of resolutions){
    const config=schedule(n,h,r),{pages,info,compileMs}=pairs[n];
    const sample=await samplePages(config,pages);
    const report={base,config,info,compileMs,...sample};
    writeFileSync(path(n,h,action==='repeat'?r+2:r),JSON.stringify(report)+'\n',{flag:'wx'});
    console.error(n,h,r,aggregate(report.runs).ratio);
  }
}
const results=[],unique=new Set();
for(const name of names)for(const h of resolutions){
  const reports=(action==='run'?[1,2]:[1,2,3,4]).map(r=>JSON.parse(readFileSync(path(name,h,r))));
  const first=reports[0].runs[0],shots={};
  for(const [i,a] of reports.entries()){
    assert.equal(a.base,base);
    assert.deepEqual(a.config,schedule(name,h,i%2+1));
    assert.deepEqual(a.info,pairs[name].info);
    assert.deepEqual(a.runs.map(t=>t.key),a.config.order);
    for(const v of a.runs){
      shots[v.key]??=v.shots;
      const tag=digest(JSON.stringify(v.groups.map(g=>g.rows)));
      assert.ok(!unique.has(tag));unique.add(tag);
    }
    verifySamples(a,first,key=>shots[key]);
  }
  const diff=Object.fromEntries(['hdr','rgba'].map(k=>[k,shots.current.filter((f,i)=>f[k]!==shots.previous[i][k]).length]));
  const g=first.groups[0];
  results.push({name,h,triangles:g.triangles,bytes:g.bytes,wasm:g.after.wasm,diff,
    ratios:reports.map(a=>aggregate(a.runs).ratio),...aggregate(reports.flatMap(a=>a.runs))});
}
assert.equal(unique.size,names.length*resolutions.length*(action==='run'?2:4)*4);
console.log(JSON.stringify(results,null,2));
