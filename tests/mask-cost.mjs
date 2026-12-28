// Four separate evaluations vs adjacent ranks with identical coverage.
// Both use the same compiled WL scene, traversal and raster buffers.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {stats,runBatch,replay} from './beam-cost.mjs';
import {replaceShader} from './mirror-archive.mjs';

// The first implementation is preserved before straight-segment fusion.
// Derive the exhaustive variant from it by limiting each group to one.
export function maskBuild(single=false){
  const file=join(ROOT,'acceptance/07/mirror-masks.wl'),start=performance.now();
  const current=compile(file,{portable:true,verify:validate});
  const compileMs=performance.now()-start;
  assert.ok(current.proof.ok);
  const ranked=replaceShader(current,()=>JSON.parse(readFileSync(join(ROOT,'evidence/masks/reference.json'))).shader);
  const grouped=single?current:ranked;
  const separate=replaceShader(ranked,s=>{
    assert.equal(s.split('rayEnd=4u;').length,2);
    return s.replace('rayEnd=4u;','rayEnd=rayRank+1u;');
  });
  const pages={separate:webPage(separate),grouped:webPage(grouped)};
  return {pages,compileMs,info:{source:digest(readFileSync(file)),separate:digest(pages.separate),grouped:digest(pages.grouped)}};
}

export function plan(height,round){
  assert.ok([180,720,1080,2160].includes(height)&&[1,2].includes(round));
  const [a,b]=round===1?['separate','grouped']:['grouped','separate'];
  return {width:height*16/9,height,warmup:8,frames:height===180?8:48,order:[a,b,b,a],round};
}

export async function measureMasks(config,{pages,compileMs,info},keys){
  const {width,height}=config,runs=[];
  await openPages(width,pages,async open=>{
    for(const [i,key] of config.order.entries()){
      const r=await open(key,async p=>{
        const groups=[],shots=[];
        for(const n of i%2?[8,1]:[1,8]){
          // Static camera: explicitly request a redraw every iteration.
          groups.push(await p.ev('('+runBatch+')('+JSON.stringify({name:'beam',...config})+','+n+')',150000));
        }
        for(const code of keys){
          if(code){await p.key(code,true);await p.key(code,false);}
          const shot=await p.ev('('+replay+')(1,'+width+','+height+')',60000);
          shots.push(shot);
        }
        return {key,groups,shots};
      });
      console.error(key,r.shots.map(s=>[s.rgba.slice(0,6),s.hdr.slice(0,6)]));
      runs.push(r);
    }
  });
  return {config,compileMs,info,runs};
}

export function summarize(reports,triangles=10){
  const {runs:[first],config:c,info}=reports[0];
  assert.equal(new Set(first.shots.map(s=>s.hdr)).size,4);
  assert.equal(new Set(first.shots.map(s=>s.rgba)).size,4);
  const groups={separate:[],grouped:[]};
  for(const r of reports){
    assert.deepEqual(r.info,info);
    assert.ok(r.compileMs>0);
    assert.deepEqual(r.config,plan(c.height,r.config.round));
    assert.deepEqual(r.runs.map(x=>x.key),r.config.order);
    for(const [i,{key,shots,groups:gs}] of r.runs.entries()){
      assert.deepEqual(shots,first.shots);
      assert.deepEqual(gs.map(g=>g.n),i%2?[8,1]:[1,8]);
      for(const g of gs){
        for(const field of ['adapter','browser','bytes','triangles'])assert.deepEqual(g[field],first.groups[0][field]);
        assert.ok(!g.adapter.fallback&&g.frames===c.frames+c.warmup&&g.triangles===triangles&&g.firstFrameMs>0);
        assert.equal(g.rows.length*g.n,c.frames);
        for(const [a,b] of g.rows)assert.ok(a>=0&&b>0&&b>=a);
        groups[key].push(g);
      }
    }
  }
  const results={};
  for(const [key,gs] of Object.entries(groups)){
    const rows=n=>gs.filter(g=>g.n===n).flatMap(g=>g.rows);
    const one=rows(1),batch=rows(8);
    results[key]={bytes:gs[0].bytes,first:stats(gs.filter(g=>g.n===1).map(g=>g.firstFrameMs)),
      latency:stats(one.map(r=>r[1])),overBudget:one.filter(r=>r[1]>1000/60).length,
      submit:stats(one.map(r=>r[0])),batch:stats(batch.map(r=>r[1]/8)),
      fps:8000*batch.length/batch.reduce((s,r)=>s+r[1],0)};
  }
  return results;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const data=await measureMasks(plan(+process.argv[2],+process.argv[3]),
    maskBuild(process.argv[4]==='--single'),['','Space','KeyB','KeyM']);
  console.log(JSON.stringify(data,null,2));
  summarize([data]);
}
