// Two independent pages. Identical physics ticks at every image check.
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

export function tideBuild(){
  const path=join(ROOT,'examples/tideglass/main.wl'),start=performance.now();
  const c=compile(path,{portable:true,verify:validate}),compileMs=performance.now()-start;
  assert.ok(c.proof.ok);
  const html=webPage(c);
  return {html,compileMs,info:{source:digest(readFileSync(path)),page:digest(html),wasm:digest(c.wasm)}};
}
function workload(height){
  return {name:'tide',width:height*16/9,height,warmup:16,frames:120};
}
export function tideSummary({config,groups,compileMs}){
  assert.ok(compileMs>0);
  assert.deepEqual(config,workload(config.height));
  assert.deepEqual(groups.map(r=>r.n),[1,8]);
  const [one,many]=groups;
  for(const g of groups){
    assert.deepEqual([g.tick,g.fields,g.triangles,g.frames,g.n*g.rows.length,g.adapter.fallback],
      [137,241*169*16,6,136,120,false]);
    assert.ok(g.firstFrameMs>0&&g.bytes>g.fields);
    for(const [a,b] of g.rows)assert.ok(a>=0&&b>=a&&b>0);
    for(const k of ['rgba','hdr'])assert.match(g.shot[k],/^[0-9a-f]{64}$/);
    for(const k of ['adapter','browser','bytes','shot'])assert.deepEqual(g[k],one[k]);
  }
  return {submit:stats(one.rows.map(r=>r[0])),latency:stats(one.rows.map(r=>r[1])),
    overBudget:one.rows.filter(r=>r[1]>1000/60).length,
    fps:8000*many.rows.length/many.rows.reduce((s,r)=>s+r[1],0)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {html,compileMs,info}=tideBuild(),config=workload(+process.argv[2]);
  assert.ok([720,1080,2160].includes(config.height));
  const groups=[];
  await openPages(config.width,{tide:html},async open=>{
    for(const n of [1,8])groups.push(await open('tide',async p=>{
      const g=await p.ev('('+runBatch+')('+JSON.stringify(config)+','+n+')',120000);
      const shot=await p.ev('('+replay+')(1,'+config.width+','+config.height+')',60000);
      const [tick,fields]=await p.ev('[wl.state("main.frame"),wl.world.metrics().bytes.fields]');
      return {...g,shot,tick,fields};
    }));
  });
  const data={config,info,compileMs,groups};
  data.summary=tideSummary(data);
  console.log(JSON.stringify(data,null,2));
}
