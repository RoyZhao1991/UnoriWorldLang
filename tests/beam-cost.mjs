// Compare the previous and current compiler's traversal on identical
// geometry. Each page advances the exact same two 48-tick sequences.
// Run 1 or 2 separately for an independent browser and reversed order.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from './archive-optics.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {priorBeam} from './mirror-archive.mjs';
import {digest,openPages} from './scatter-beam.mjs';

export function buildPair(name){
  assert.ok(['beam','lantern'].includes(name));
  const file=name==='beam'?'acceptance/07/mirror-scatter.wl':'examples/lantern/main.wl';
  const path=join(ROOT,file),start=performance.now();
  const current=compile(path,{portable:true,verify:validate});
  const compileMs=performance.now()-start;
  assert.ok(current.proof.ok);
  const pair={previous:priorBeam(current),current};
  const pages={},builds={};
  for(const [k,c] of Object.entries(pair)){
    const html=webPage(c);pages[k]=html;
    builds[k]={wasm:digest(c.wasm),page:digest(html),bytes:c.wasm.byteLength};
  }
  const info={file,source:digest(readFileSync(path)),steps:current.meta.cinema.rayScatterSteps,builds};
  return {info,pages,compileMs};
}
function plan(round){
  assert.ok(round===1||round===2);
  const a=round===1?'previous':'current',b=round===1?'current':'previous';
  return [a,b,b,a].map((version,i)=>({version,batches:i%2?[8,1]:[1,8]}));
}
export function configFor(name,height,round,info){
  assert.ok([720,1080,2160].includes(height));
  return {name,width:height*16/9,height,round,plan:plan(round),warmup:8,frames:40,info};
}
export async function runBatch({width,height,warmup,frames,name},n){
  const q=wl.renderer.device.queue,c=wl.world.cinema;
  const start=c.stats.frames,rows=[];
  await q.onSubmittedWorkDone();
  for(let i=-warmup;i<frames;i+=n){
    const t=performance.now();
    for(let k=0;k<n;k++){
      if(wl.step(1))throw Error('step');
      if(name==='beam')wl.renderer.redraw();
      if(!wl.frame(0))throw Error('redraw');
    }
    const sent=performance.now();
    await q.onSubmittedWorkDone();
    if(i>=0)rows.push([sent-t,performance.now()-t]);
  }
  const canvas=document.querySelector('canvas');
  if(canvas.width!==width||canvas.height!==height||wl.renderScale!==1||wl.lost||wl.trap||
      wl.renderer.errors.length||c.stats.frames-start!==warmup+frames)throw Error('invalid draw sequence');
  const m=wl.world.metrics();
  return {n,rows,frames:c.stats.frames-start,adapter:m.adapter,browser:navigator.userAgent,bytes:m.gpuKnownBytes,
    firstFrameMs:wl.firstFrameMs,triangles:c.stats.rayTriangles};
}
export async function replay(ticks,width,height){
  const hash=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
    x=>x.toString(16).padStart(2,'0')).join('');
  wl.step(ticks);
  const rgba=await wl.pixels(0),c=wl.world.cinema,frames=c.stats.frames;
  if(c.save().patch.taa!==0)throw Error('jitter');
  let copy;
  c.set({taa:.5});
  try{copy=c.snapshot();}finally{c.set({taa:0});}
  const {w,h,image}= (await copy).temporal;
  if(w!==width||h!==height||rgba.length!==width*height*4||image.length!==width*height*8||
    c.stats.frames!==frames||wl.trap||wl.lost||wl.renderer.errors.length)throw Error('unstable readback');
  return {rgba:await hash(rgba),hdr:await hash(image)};
}
export function stats(rows){
  const a=rows.toSorted((x,y)=>x-y),n=a.length;
  assert.ok(n&&n%2===0);
  return {n,median:(a[n/2]+a[n/2-1])/2,p95:a[Math.ceil(n*.95)-1],p99:a[Math.ceil(n*.99)-1]};
}
export function summarize(reports){
  const {config:c,runs:[first]}=reports[0];
  const work=c.name==='lantern';
  const shots=first.shots;
  assert.equal(shots.length,work?5:6);
  for(const r of shots)for(const k of ['rgba','hdr'])assert.match(r[k],/^[0-9a-f]{64}$/);
  assert.ok(new Set(shots.map(r=>r.hdr)).size>=(work?5:4));
  const old=JSON.parse(readFileSync(join(ROOT,'evidence/scatter/bounded-'+c.name+'-'+c.height+'.json')));
  assert.deepEqual(c.info.builds.previous,old.config.info.builds.bounded);
  assert.deepEqual(shots[0],old.runs[0].replay[0]);
  for(const {config,runs,compileMs} of reports){
    assert.ok(compileMs>0);
    assert.deepEqual(config,configFor(c.name,c.height,config.round,c.info));
    assert.deepEqual(runs.map(r=>({version:r.version,batches:r.groups.map(g=>g.n)})),config.plan);
    for(const {groups,shots:images} of runs){
      assert.deepEqual(images,shots);
      for(const g of groups){
        for(const k of ['adapter','browser','bytes','triangles'])assert.deepEqual(g[k],first.groups[0][k]);
        assert.ok(g.adapter.fallback===false&&g.bytes>0&&g.firstFrameMs>0);
        assert.equal(g.frames,c.warmup+c.frames);
        assert.equal(g.triangles,work?42:16);
        assert.equal(g.rows.length*g.n,c.frames);
        for(const [a,b] of g.rows)assert.ok(a>=0&&b>=a&&b>0);
      }
    }
  }
  const summary={};
  for(const version of ['previous','current']){
    const runs=reports.flatMap(r=>r.runs.filter(q=>q.version===version));
    const rows=n=>runs.flatMap(r=>r.groups.find(q=>q.n===n).rows);
    const one=rows(1),many=rows(8);
    summary[version]={submit:stats(one.map(r=>r[0])),latency:stats(one.map(r=>r[1])),
      overBudget:one.filter(r=>r[1]>1000/60).length,
      grouped:stats(many.map(r=>r[1]/8)),fps:8000*many.length/many.reduce((s,r)=>s+r[1],0)};
  }
  return summary;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [name,h,round]=process.argv.slice(2),{pages,info,compileMs}=buildPair(name);
  const config=configFor(name,+h,+round,info),runs=[];
  await openPages(config.width,pages,async open=>{
    for(const {version,batches} of config.plan){
      const r=await open(version,async p=>{
        const groups=[],shots=[];
        async function shot(action){
          if(typeof action==='string'){await p.key(action,true);await p.key(action,false);}
          const params=[typeof action==='string'?1:action,config.width,config.height].join(',');
          shots.push(await p.ev('('+replay+')('+params+')',60000));
        }
        for(const n of batches){
          groups.push(await p.ev('('+runBatch+')('+JSON.stringify(config)+','+n+')',120000));
          await shot(1);
        }
        for(const action of name==='beam'?['KeyB','Digit1','Space','Digit2']:[13,57,104])await shot(action);
        return {version,groups,shots};
      });
      runs.push(r);
      console.error(version,stats(r.groups.find(g=>g.n===1).rows.map(r=>r[1])).median);
    }
  });
  const data={config,compileMs,runs};
  data.summary=summarize([data]);
  console.log(JSON.stringify(data,null,2));
}
