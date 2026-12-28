// Full animated work, including simulation, HUD, off-screen meshes and foam.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from './archive-optics.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {stats,runBatch,replay} from './beam-cost.mjs';

const file=join(ROOT,'examples/breakwater/main.wl'),start=performance.now();
const c=compile(file,{verify:validate,portable:true});
const compileMs=performance.now()-start;
assert.ok(c.proof.ok&&c.meta.rayDeep);
// Archive of the original median-partition path before deformable refits.
const film=webPage(c,undefined,{deformRefit:false}),info={source:digest(readFileSync(file)),page:digest(film)};
function config(height){
  assert.ok([720,1080,2160].includes(height));
  return {width:height*16/9,height,warmup:8,frames:96,name:'breakwater'};
}
function check(data){
  const {width,height,frames,warmup}=data.config;
  assert.deepEqual(data.config,config(height));
  assert.deepEqual(data.info,info);
  assert.deepEqual(data.ticks,[0,frames+warmup,(frames+warmup)*2,(frames+warmup)*2+2]);
  assert.deepEqual(data.groups.map(g=>g.n),[1,8]);
  const [a,b]=data.groups;
  for(const g of data.groups){
    assert.equal(g.triangles,12906);
    assert.equal(g.frames,frames+warmup);assert.equal(g.rows.length*g.n,frames);
    assert.deepEqual(g.adapter,a.adapter);assert.equal(g.adapter.fallback,false);assert.equal(g.browser,a.browser);
    assert.ok(g.bytes>0&&g.firstFrameMs>0&&data.compileMs>0);
    for(const [cpu,total] of g.rows)assert.ok(cpu>=0&&total>0&&total>=cpu);
  }
  for(const k of ['rgba','hdr']){
    assert.equal(new Set(data.shots.map(s=>s[k])).size,2);
    for(const s of data.shots)assert.match(s[k],/^[a-f0-9]{64}$/);
  }
  const single=a.rows.map(r=>r[1]);
  return {width,height,compileMs:data.compileMs,firstFrameMs:a.firstFrameMs,bytes:a.bytes,
    adapter:a.adapter,browser:a.browser,triangles:a.triangles,submitMs:stats(a.rows.map(r=>r[0])),
    single:stats(single),overBudget:single.filter(t=>t>1000/60).length,
    fps:frames*1000/b.rows.reduce((s,r)=>s+r[1],0)};
}
if(process.argv[2]){
  const params=config(+process.argv[2]),{width,height}=params;
  await openPages(width,{film},async open=>{
    const data=await open('film',async p=>{
      const tick=()=>p.ev('wl.state("main.frame")');
      const ticks=[await tick()],groups=[],shots=[];
      for(const n of [1,8]){
        groups.push(await p.ev('('+runBatch+')('+JSON.stringify(params)+','+n+')',240000));
        ticks.push(await tick());
      }
      for(let i=0;i<2;i++)shots.push(await p.ev('('+replay+')(1,'+width+','+height+')',60000));
      ticks.push(await tick());
      return {config:params,info,compileMs,groups,ticks,shots};
    });
    console.error(check(data));console.log(JSON.stringify(data,null,2));
  });
}else{
  console.log(JSON.stringify([720,1080,2160].map(h=>check(JSON.parse(
    readFileSync(join(ROOT,'evidence/deep/breakwater-'+h+'.json'))))),null,2));
}
