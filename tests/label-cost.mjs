// Same shader, WL input and glyphs. The comparison variant rasterizes
// an independent label array for the secondary group. Count the actual
// CPU upload payload, not a presumed GPU allocation granularity.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {runBatch,replay,stats} from './beam-cost.mjs';

export function labelBuild(){
  const entry=join(ROOT,'acceptance/07/mirror-label.wl'),start=performance.now();
  const c=compile(entry,{portable:true,verify:validate});
  const compileMs=performance.now()-start;
  assert.ok(c.proof.ok&&c.meta.rayImages.labels&&c.meta.labels.length===12);
  const text=webPage(c);
  const write='dev.queue.writeTexture({texture:tex,origin:[0,0,layer],mipLevel:level}';
  assert.equal(text.split(write).length,2);
  const shared=text.replace(write,'(globalThis.auditLabels??=[]).push([level,w*h*count]);'+write);
  const separate=shared.replace('meta.rayImages.labels?common.slice(6,8):[]',
    'meta.rayImages.labels?labelAtlas(dev,meta.labels):[]');
  assert.ok(separate!==shared);
  const info={source:digest(readFileSync(entry)),shader:digest(c.meta.rayShader),
    unmetered:digest(text),shared:digest(shared),separate:digest(separate)};
  return {pages:{shared,separate},info,compileMs};
}

function plan(height,round){
  assert.ok([1080,2160].includes(height)&&[1,2].includes(round));
  const [a,b]=round===1?['shared','separate']:['separate','shared'];
  return {width:height*16/9,height,order:[a,b,b,a],round,frames:32,warmup:8};
}

export async function measure(height,round){
  const config=plan(height,round),{width}=config;
  const {pages,info,compileMs}=labelBuild();
  const runs=[];
  await openPages(width,pages,async open=>{
    for(const [i,key] of config.order.entries()){
      const run=await open(key,async p=>{
        const groups=[],shots=[];
        for(const n of i%2?[8,1]:[1,8]){
          // Use the existing forced-redraw mode so a static scene cannot
          // win by reusing the previous frame.
          const opts={...config,name:'beam'};
          groups.push(await p.ev('('+runBatch+')('+JSON.stringify(opts)+','+n+')',120000));
        }
        for(const code of ['','ArrowRight','KeyM']){
          if(code){await p.key(code,true);await p.key(code,false);}
          shots.push(await p.ev('('+replay+')(1,'+width+','+height+')',60000));
        }
        const writes=await p.ev('globalThis.auditLabels');
        return {key,groups,shots,writes};
      });
      runs.push(run);
      console.error(height,round,key,run.writes.length,run.shots.map(r=>r.hdr.slice(0,6)));
    }
  });
  return {config,compileMs,info,runs};
}

export function labelSummary(reps){
  const {info,config:{height},runs:[first]}=reps[0],result={};
  assert.deepEqual(info,labelBuild().info);
  const payload=Array.from({length:8},(_,i)=>[i,(256>>i)*(128>>i)*12]);
  assert.equal(first.shots.length,3);
  for(const field of ['hdr','rgba']){
    for(const r of first.shots)assert.match(r[field],/^[0-9a-f]{64}$/);
    assert.equal(new Set(first.shots.map(r=>r[field])).size,3);
  }
  for(const r of reps){
    const c=r.config;
    assert.deepEqual(c,plan(height,c.round));
    assert.deepEqual(r.info,info);
    assert.ok(r.compileMs>0);
    assert.deepEqual(r.runs.map(v=>v.key),c.order);
    for(const [i,{key,groups,shots,writes}] of r.runs.entries()){
      assert.deepEqual(writes,key==='shared'?payload:payload.concat(payload));
      assert.deepEqual(shots,first.shots);
      assert.deepEqual(groups.map(g=>g.n),i%2?[8,1]:[1,8]);
      for(const g of groups){
        for(const k of ['adapter','browser'])assert.deepEqual(g[k],first.groups[0][k]);
        assert.ok(g.firstFrameMs>0&&!g.adapter.fallback&&g.frames===c.frames+c.warmup);
        assert.ok(g.triangles>0&&g.triangles===first.groups[0].triangles);
        assert.equal(g.rows.length*g.n,c.frames);
        for(const [a,b] of g.rows)assert.ok(a>=0&&b>=a&&b>0);
      }
    }
  }
  for(const key of ['separate','shared']){
    const cases=reps.flatMap(r=>r.runs.filter(a=>a.key===key));
    const groups=cases.flatMap(r=>r.groups);
    const latency=n=>groups.filter(g=>g.n===n).flatMap(g=>g.rows.map(t=>t[1]/n));
    const single=latency(1),series=latency(8);
    result[key]={writes:cases[0].writes.length,bytes:cases[0].writes.reduce((s,r)=>s+r[1],0),
      first:stats(cases.map(c=>c.groups[0].firstFrameMs)),single:stats(single),batch:stats(series),
      overBudget:single.filter(v=>v>1000/60).length,fps:1000*series.length/series.reduce((s,v)=>s+v,0)};
  }
  return result;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const report=await measure(+process.argv[2],+process.argv[3]);
  console.log(JSON.stringify(report,null,2));
  labelSummary([report]);
}
