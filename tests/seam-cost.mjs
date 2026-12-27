// Uniform emissive card. Compare the two geometric tests at the same hit depth.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {runBatch,stats} from './beam-cost.mjs';

export function seamBuild(){
  const c=compile(join(ROOT,'acceptance/07/mirror-seam.wl'),{portable:true,verify:validate});
  assert.ok(c.proof.ok);
  const pages={previous:webPage(c,undefined,{watertightRays:false}),current:webPage(c)};
  const info={wasm:digest(c.wasm),previous:digest(pages.previous),current:digest(pages.current)};
  assert.notEqual(info.previous,info.current);
  return {pages,info};
}
async function inspect(){
  const c=wl.world.cinema;
  if(c.save().patch.taa!==0)throw Error('unexpected TAA');
  let copy;
  c.set({taa:.5});
  try{copy=c.snapshot();}finally{c.set({taa:0});}
  const {w,h,image:b}=(await copy).temporal;
  const data=new Float16Array(b.buffer,b.byteOffset,b.byteLength/2);
  const bad=[];let count=0;
  for(let k=0;k<data.length;k+=4){
    if(data[k]!==.25||data[k+1]!==.75||data[k+2]!==.75){
      count++;
      if(bad.length<32)bad.push([(k/4)%w,Math.floor(k/(4*w))]);
    }
  }
  return {w,h,count,bad};
}
const order=['previous','current','current','previous'];
export function seamSummary({config,runs}){
  const {width,height}=config;
  assert.deepEqual(config,{name:'beam',width:height*16/9,height,frames:64,warmup:8});
  assert.deepEqual(runs.map(r=>r.key),order);
  const summary={};
  for(const key of ['previous','current']){
    const pair=runs.filter(r=>r.key===key);
    const {image}=pair[0];
    assert.deepEqual([image.w,image.h],[width,height]);
    for(const r of pair){
      assert.deepEqual(r.image,image);
      assert.deepEqual(r.groups.map(g=>g.n),[1,8]);
      for(const g of r.groups){
        assert.deepEqual([g.rows.length*g.n,g.frames,g.triangles,g.adapter.fallback],[64,72,4,false]);
        for(const k of ['bytes','browser','adapter'])assert.deepEqual(g[k],runs[0].groups[0][k]);
        for(const [a,b] of g.rows)assert.ok(a>=0&&b>=a&&b>0);
      }
    }
    if(key==='current')assert.equal(image.count,0);
    const single=pair.flatMap(r=>r.groups[0].rows),many=pair.flatMap(r=>r.groups[1].rows);
    summary[key]={errors:image.count,latency:stats(single.map(r=>r[1])),fps:8000*many.length/many.reduce((s,r)=>s+r[1],0)};
  }
  return summary;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {pages,info}=seamBuild(),height=+process.argv[2],width=height*16/9,runs=[];
  const config={name:'beam',width,height,frames:64,warmup:8};
  await openPages(width,pages,async open=>{
    for(const key of order)runs.push(await open(key,async p=>{
      const groups=[];
      for(const n of [1,8])groups.push(await p.ev('('+runBatch+')('+JSON.stringify(config)+','+n+')',120000));
      const image=await p.ev('('+inspect+')()',60000);
      console.error(key,height,image.count,image.bad.slice(0,2));
      return {key,groups,image};
    }));
  });
  const data={info,config,runs};
  data.summary=seamSummary(data);
  console.log(JSON.stringify(data,null,2));
}
